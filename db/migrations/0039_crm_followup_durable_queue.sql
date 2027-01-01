-- Durable, internal-only CRM reminder queue with leases and bounded retry.
-- This queue never sends Telegram, Bale, Rubika, Instagram, email, or other external messages.
CREATE TABLE public.crm_followup_reminder_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  crm_lead_id uuid NOT NULL REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  recipient_user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  due_at timestamptz NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','completed','cancelled','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_expires_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (
    (status = 'processing' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR
    (status <> 'processing' AND lease_token IS NULL AND lease_expires_at IS NULL)
  )
);

CREATE INDEX crm_followup_reminder_jobs_due_idx
  ON public.crm_followup_reminder_jobs (available_at, created_at)
  WHERE status = 'pending';

CREATE INDEX crm_followup_reminder_jobs_expired_lease_idx
  ON public.crm_followup_reminder_jobs (lease_expires_at)
  WHERE status = 'processing';

CREATE INDEX crm_followup_reminder_jobs_workspace_status_idx
  ON public.crm_followup_reminder_jobs (workspace_id, status, created_at DESC);

REVOKE ALL ON TABLE public.crm_followup_reminder_jobs FROM PUBLIC, app_preview_runtime;

CREATE OR REPLACE FUNCTION public.app_claim_due_crm_followup_jobs(p_batch_size integer DEFAULT 20)
RETURNS TABLE(job_id uuid, lease_token uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF p_batch_size IS NULL OR p_batch_size < 1 OR p_batch_size > 50 THEN
    RAISE EXCEPTION 'p_batch_size must be between 1 and 50';
  END IF;

  -- Enqueue one immutable job per lead + due timestamp + valid recipient.
  WITH due_candidates AS (
    SELECT l.workspace_id, l.id AS lead_id, l.next_followup_at,
      COALESCE(assignee.user_id, w.owner_user_id) AS recipient_user_id,
      ROW_NUMBER() OVER (
        PARTITION BY l.workspace_id
        ORDER BY l.next_followup_at, l.id
      ) AS workspace_rank
    FROM public.crm_leads l
    JOIN public.workspaces w ON w.id = l.workspace_id
    LEFT JOIN LATERAL (
      SELECT m.user_id
      FROM public.workspace_members m
      WHERE m.workspace_id = l.workspace_id
        AND m.user_id = l.assigned_to_user_id
        AND m.role IN ('owner','admin','operator')
      LIMIT 1
    ) assignee ON true
    WHERE l.next_followup_at IS NOT NULL
      AND l.next_followup_at <= now()
      AND l.stage NOT IN ('won','lost')
      AND l.merged_into_lead_id IS NULL
      AND w.status = 'active'
      AND COALESCE(assignee.user_id, w.owner_user_id) IS NOT NULL
  ),
  bounded_due AS (
    SELECT workspace_id, lead_id, next_followup_at, recipient_user_id
    FROM due_candidates
    WHERE workspace_rank <= p_batch_size
    ORDER BY next_followup_at, lead_id
    LIMIT p_batch_size * 2
  )
  INSERT INTO public.crm_followup_reminder_jobs
    (workspace_id, crm_lead_id, recipient_user_id, due_at, idempotency_key)
  SELECT workspace_id, lead_id, recipient_user_id, next_followup_at,
    'crm-followup:' || lead_id::text || ':' ||
      to_char(next_followup_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS.US') || ':' ||
      recipient_user_id
  FROM bounded_due
  ON CONFLICT (idempotency_key) DO NOTHING;

  -- A changed due date, reassignment, closed lead, or inactive workspace
  -- invalidates only unfinished jobs. Completed jobs remain as audit history.
  UPDATE public.crm_followup_reminder_jobs j
  SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
      last_error = 'Superseded by a changed CRM follow-up or workspace state',
      updated_at = now()
  WHERE j.status IN ('pending','processing')
    AND NOT EXISTS (
      SELECT 1
      FROM public.crm_leads l
      JOIN public.workspaces w ON w.id = l.workspace_id
      LEFT JOIN LATERAL (
        SELECT m.user_id
        FROM public.workspace_members m
        WHERE m.workspace_id = l.workspace_id
          AND m.user_id = l.assigned_to_user_id
          AND m.role IN ('owner','admin','operator')
        LIMIT 1
      ) assignee ON true
      WHERE l.id = j.crm_lead_id
        AND l.workspace_id = j.workspace_id
        AND l.next_followup_at = j.due_at
        AND l.stage NOT IN ('won','lost')
        AND l.merged_into_lead_id IS NULL
        AND w.status = 'active'
        AND COALESCE(assignee.user_id, w.owner_user_id) = j.recipient_user_id
    );

  -- Exhausted leases become visible terminal failures instead of remaining stuck.
  UPDATE public.crm_followup_reminder_jobs
  SET status = 'failed', lease_token = NULL, lease_expires_at = NULL,
      last_error = COALESCE(last_error, 'Worker lease expired after maximum attempts'),
      updated_at = now()
  WHERE status = 'processing'
    AND lease_expires_at <= now()
    AND attempts >= max_attempts;

  -- Atomic claim; crashed workers are recoverable after the 2-minute lease.
  RETURN QUERY
  WITH candidates AS (
    SELECT j.id
    FROM public.crm_followup_reminder_jobs j
    WHERE (j.status = 'pending' AND j.available_at <= now())
       OR (j.status = 'processing' AND j.lease_expires_at <= now() AND j.attempts < j.max_attempts)
    ORDER BY j.available_at, j.created_at, j.id
    FOR UPDATE SKIP LOCKED
    LIMIT p_batch_size
  )
  UPDATE public.crm_followup_reminder_jobs j
  SET status = 'processing',
      attempts = j.attempts + 1,
      lease_token = gen_random_uuid(),
      lease_expires_at = now() + interval '2 minutes',
      updated_at = now()
  FROM candidates c
  WHERE j.id = c.id
  RETURNING j.id, j.lease_token;
END
$function$;

CREATE OR REPLACE FUNCTION public.app_process_crm_followup_reminder_job(p_job_id uuid, p_lease_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  job_row public.crm_followup_reminder_jobs%ROWTYPE;
  lead_row record;
  run_id uuid;
  existing_notification_id uuid;
  notification_id uuid;
  error_message text;
  final_status text;
  retry_at timestamptz;
BEGIN
  SELECT * INTO job_row
  FROM public.crm_followup_reminder_jobs
  WHERE id = p_job_id
    AND status = 'processing'
    AND lease_token = p_lease_token
    AND lease_expires_at > now()
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','lease_lost');
  END IF;

  BEGIN
    SELECT l.id AS lead_id, l.workspace_id, l.next_followup_at, l.stage,
      l.merged_into_lead_id, w.status AS workspace_status,
      COALESCE(assignee.user_id, w.owner_user_id) AS recipient_user_id,
      COALESCE(NULLIF(l.display_name_override,''), NULLIF(l.source_display_name,''), 'مشتری') AS customer_name,
      COALESCE(NULLIF(l.next_action,''), 'پیگیری مشتری') AS next_action
    INTO lead_row
    FROM public.crm_leads l
    JOIN public.workspaces w ON w.id = l.workspace_id
    LEFT JOIN LATERAL (
      SELECT m.user_id
      FROM public.workspace_members m
      WHERE m.workspace_id = l.workspace_id
        AND m.user_id = l.assigned_to_user_id
        AND m.role IN ('owner','admin','operator')
      LIMIT 1
    ) assignee ON true
    WHERE l.id = job_row.crm_lead_id
      AND l.workspace_id = job_row.workspace_id;

    IF NOT FOUND
      OR lead_row.next_followup_at IS DISTINCT FROM job_row.due_at
      OR lead_row.stage IN ('won','lost')
      OR lead_row.merged_into_lead_id IS NOT NULL
      OR lead_row.workspace_status IS DISTINCT FROM 'active'
      OR lead_row.recipient_user_id IS DISTINCT FROM job_row.recipient_user_id THEN
      UPDATE public.crm_followup_reminder_jobs
      SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
          last_error = 'CRM follow-up is no longer current',
          updated_at = now()
      WHERE id = p_job_id;
      RETURN jsonb_build_object('status','cancelled');
    END IF;

    -- Re-open a failed run for its next bounded attempt; never overwrite success.
    INSERT INTO public.automation_runs
      (workspace_id, trigger_event, status, trigger_payload, result, finished_at)
    VALUES (
      job_row.workspace_id, 'crm.followup.due', 'running',
      jsonb_build_object('lead_id', job_row.crm_lead_id, 'due_at', job_row.due_at,
        'recipient_user_id', job_row.recipient_user_id, 'idempotency_key', job_row.idempotency_key),
      '{}'::jsonb, NULL
    )
    ON CONFLICT ((trigger_payload->>'idempotency_key'))
      WHERE trigger_event = 'crm.followup.due'
    DO UPDATE SET status = 'running', result = '{}'::jsonb, finished_at = NULL
      WHERE public.automation_runs.status = 'failed'
    RETURNING id INTO run_id;

    IF run_id IS NULL THEN
      SELECT (ar.result->>'notification_id')::uuid
      INTO existing_notification_id
      FROM public.automation_runs ar
      WHERE ar.trigger_event = 'crm.followup.due'
        AND ar.trigger_payload->>'idempotency_key' = job_row.idempotency_key
        AND ar.status = 'succeeded';

      IF existing_notification_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.notifications n WHERE n.id = existing_notification_id) THEN
        UPDATE public.crm_followup_reminder_jobs
        SET status = 'completed', completed_at = COALESCE(completed_at, now()),
            lease_token = NULL, lease_expires_at = NULL, last_error = NULL, updated_at = now()
        WHERE id = p_job_id;
        RETURN jsonb_build_object('status','completed','idempotent',true);
      END IF;
      RAISE EXCEPTION 'An automation run with this idempotency key is already active';
    END IF;

    INSERT INTO public.notifications
      (user_id, kind, title, body, scheduled_for, sent_at,
       related_workspace_id, related_entity_id, related_due_at)
    VALUES (
      job_row.recipient_user_id, 'crm_followup_due', 'زمان پیگیری مشتری رسیده',
      'مشتری: ' || lead_row.customer_name || E'\n' ||
      'اقدام بعدی: ' || lead_row.next_action || E'\n' ||
      'موعد ثبت‌شده: ' || to_char(job_row.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC',
      job_row.due_at, now(), job_row.workspace_id, job_row.crm_lead_id, job_row.due_at
    )
    RETURNING id INTO notification_id;

    INSERT INTO public.notification_deliveries
      (notification_id, channel, delivery_key, status, attempts, sent_at)
    VALUES (notification_id, 'in_app', job_row.idempotency_key, 'sent', 1, now())
    ON CONFLICT (delivery_key) DO NOTHING;

    INSERT INTO public.crm_activities
      (workspace_id, crm_lead_id, actor_user_id, activity_type, title, body, metadata)
    VALUES (
      job_row.workspace_id, job_row.crm_lead_id, NULL, 'followup_reminder_sent',
      'یادآوری موعد پیگیری',
      'یادآوری داخلی برای ' || lead_row.customer_name || ' در پنل ثبت شد.',
      jsonb_build_object('automation_run_id', run_id, 'notification_id', notification_id,
        'recipient_user_id', job_row.recipient_user_id, 'due_at', job_row.due_at,
        'idempotency_key', job_row.idempotency_key, 'attempt', job_row.attempts)
    );

    UPDATE public.automation_runs
    SET status = 'succeeded',
      result = jsonb_build_object('notification_id', notification_id, 'channel', 'in_app',
        'external_message_sent', false, 'attempt', job_row.attempts),
      finished_at = now()
    WHERE id = run_id;

    UPDATE public.crm_followup_reminder_jobs
    SET status = 'completed', completed_at = now(), lease_token = NULL,
        lease_expires_at = NULL, last_error = NULL, updated_at = now()
    WHERE id = p_job_id;

    RETURN jsonb_build_object('status','completed','notification_id',notification_id);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS error_message = MESSAGE_TEXT;
    error_message := left(COALESCE(error_message,'Unknown reminder processing error'), 1000);
  END;

  -- The inner exception block rolls back partial notification/run/activity writes.
  -- Persist a bounded exponential retry or terminal failure outside that savepoint.
  UPDATE public.crm_followup_reminder_jobs
  SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END,
      available_at = CASE
        WHEN attempts >= max_attempts THEN available_at
        ELSE now() + make_interval(secs => LEAST(3600, (30 * power(2, GREATEST(attempts - 1, 0)))::integer))
      END,
      lease_token = NULL, lease_expires_at = NULL,
      last_error = error_message, updated_at = now()
  WHERE id = p_job_id
    AND status = 'processing'
    AND lease_token = p_lease_token
  RETURNING status, available_at INTO final_status, retry_at;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','lease_lost');
  END IF;

  INSERT INTO public.automation_runs
    (workspace_id, trigger_event, status, trigger_payload, result, finished_at)
  VALUES (
    job_row.workspace_id, 'crm.followup.due', 'failed',
    jsonb_build_object('lead_id', job_row.crm_lead_id, 'due_at', job_row.due_at,
      'recipient_user_id', job_row.recipient_user_id, 'idempotency_key', job_row.idempotency_key),
    jsonb_build_object('error', error_message, 'attempt', job_row.attempts,
      'retry_at', CASE WHEN final_status = 'pending' THEN retry_at ELSE NULL END),
    now()
  )
  ON CONFLICT ((trigger_payload->>'idempotency_key'))
    WHERE trigger_event = 'crm.followup.due'
  DO UPDATE SET status = 'failed', result = EXCLUDED.result, finished_at = now()
    WHERE public.automation_runs.status <> 'succeeded';

  RETURN jsonb_build_object('status', final_status, 'attempt', job_row.attempts,
    'retry_at', CASE WHEN final_status = 'pending' THEN retry_at ELSE NULL END,
    'error', error_message);
END
$function$;

REVOKE ALL ON FUNCTION public.app_claim_due_crm_followup_jobs(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_process_crm_followup_reminder_job(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_claim_due_crm_followup_jobs(integer) TO app_preview_runtime;
GRANT EXECUTE ON FUNCTION public.app_process_crm_followup_reminder_job(uuid, uuid) TO app_preview_runtime;

COMMENT ON TABLE public.crm_followup_reminder_jobs IS
  'Internal-only CRM reminder queue with idempotency, expiring worker leases, bounded retry/backoff, and terminal failure state. No external messaging.';
