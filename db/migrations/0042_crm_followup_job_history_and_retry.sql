-- Workspace-scoped audit history and safe manual retry for CRM follow-up jobs.
-- The queue remains internal-only; this migration does not add external delivery.

CREATE TABLE public.crm_followup_reminder_job_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.crm_followup_reminder_jobs(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN (
    'enqueued','claimed','retry_scheduled','completed','cancelled','failed','manual_retry_requested'
  )),
  actor_user_id text REFERENCES public."user"(id) ON DELETE SET NULL,
  from_status text,
  to_status text NOT NULL,
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
  error_message text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX crm_followup_job_events_workspace_created_idx
  ON public.crm_followup_reminder_job_events (workspace_id, created_at DESC);
CREATE INDEX crm_followup_job_events_job_created_idx
  ON public.crm_followup_reminder_job_events (job_id, created_at DESC);

REVOKE ALL ON TABLE public.crm_followup_reminder_job_events FROM PUBLIC, app_preview_runtime;

CREATE OR REPLACE FUNCTION public.app_record_crm_followup_job_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_event_type text;
  v_actor text;
BEGIN
  v_actor := NULLIF(current_setting('app.crm_followup_actor_user_id', true), '');

  IF TG_OP = 'INSERT' THEN
    v_event_type := 'enqueued';
  ELSIF NEW.status = 'processing'
    AND (OLD.status IS DISTINCT FROM NEW.status OR NEW.attempts > OLD.attempts) THEN
    v_event_type := 'claimed';
  ELSIF NEW.status = 'pending' AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_event_type := CASE WHEN OLD.status = 'failed'
      THEN 'manual_retry_requested' ELSE 'retry_scheduled' END;
  ELSIF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_event_type := 'completed';
  ELSIF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_event_type := 'cancelled';
  ELSIF NEW.status = 'failed' AND OLD.status IS DISTINCT FROM NEW.status THEN
    v_event_type := 'failed';
  END IF;

  IF v_event_type IS NOT NULL THEN
    INSERT INTO public.crm_followup_reminder_job_events
      (workspace_id, job_id, event_type, actor_user_id, from_status, to_status,
       attempt, error_message, metadata)
    VALUES (
      NEW.workspace_id, NEW.id, v_event_type, v_actor,
      CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.status END,
      NEW.status, NEW.attempts, left(NEW.last_error, 1000),
      jsonb_build_object(
        'due_at', NEW.due_at,
        'available_at', NEW.available_at,
        'attempts', NEW.attempts,
        'max_attempts', NEW.max_attempts
      )
    );
  END IF;

  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION public.app_record_crm_followup_job_event() FROM PUBLIC;

CREATE TRIGGER crm_followup_reminder_job_events_audit
AFTER INSERT OR UPDATE OF status, attempts, available_at, last_error
ON public.crm_followup_reminder_jobs
FOR EACH ROW
EXECUTE FUNCTION public.app_record_crm_followup_job_event();

CREATE OR REPLACE FUNCTION public.app_list_crm_followup_reminder_jobs(
  p_workspace_id uuid,
  p_actor_user_id text,
  p_limit integer DEFAULT 30
)
RETURNS TABLE (
  job_id uuid,
  crm_lead_id uuid,
  recipient_user_id text,
  due_at timestamptz,
  status text,
  attempts integer,
  max_attempts integer,
  available_at timestamptz,
  last_error text,
  created_at timestamptz,
  updated_at timestamptz,
  completed_at timestamptz,
  events jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF p_workspace_id IS NULL OR p_actor_user_id IS NULL OR length(p_actor_user_id) = 0 THEN
    RAISE EXCEPTION 'workspace and actor are required' USING ERRCODE = '22023';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 100' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.workspaces w
    WHERE w.id = p_workspace_id
      AND (
        w.owner_user_id = p_actor_user_id
        OR EXISTS (
          SELECT 1 FROM public.workspace_members m
          WHERE m.workspace_id = w.id AND m.user_id = p_actor_user_id
        )
      )
  ) THEN
    RAISE EXCEPTION 'workspace access denied' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT j.id, j.crm_lead_id, j.recipient_user_id, j.due_at, j.status,
    j.attempts, j.max_attempts, j.available_at, j.last_error,
    j.created_at, j.updated_at, j.completed_at,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', recent.id,
          'event_type', recent.event_type,
          'actor_user_id', recent.actor_user_id,
          'from_status', recent.from_status,
          'to_status', recent.to_status,
          'attempt', recent.attempt,
          'error_message', recent.error_message,
          'metadata', recent.metadata,
          'created_at', recent.created_at
        ) ORDER BY recent.created_at DESC
      )
      FROM (
        SELECT e.id, e.event_type, e.actor_user_id, e.from_status, e.to_status,
          e.attempt, e.error_message, e.metadata, e.created_at
        FROM public.crm_followup_reminder_job_events e
        WHERE e.job_id = j.id AND e.workspace_id = j.workspace_id
        ORDER BY e.created_at DESC
        LIMIT 10
      ) recent
    ), '[]'::jsonb)
  FROM public.crm_followup_reminder_jobs j
  WHERE j.workspace_id = p_workspace_id
  ORDER BY j.updated_at DESC, j.id DESC
  LIMIT p_limit;
END
$function$;

REVOKE ALL ON FUNCTION public.app_list_crm_followup_reminder_jobs(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_list_crm_followup_reminder_jobs(uuid, text, integer) TO app_preview_runtime;

CREATE OR REPLACE FUNCTION public.app_request_crm_followup_job_retry(
  p_job_id uuid,
  p_actor_user_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  job_row public.crm_followup_reminder_jobs%ROWTYPE;
  lead_row record;
BEGIN
  IF p_job_id IS NULL OR p_actor_user_id IS NULL OR length(p_actor_user_id) = 0 THEN
    RAISE EXCEPTION 'job and actor are required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO job_row
  FROM public.crm_followup_reminder_jobs
  WHERE id = p_job_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.workspaces w
    WHERE w.id = job_row.workspace_id
      AND (
        w.owner_user_id = p_actor_user_id
        OR EXISTS (
          SELECT 1 FROM public.workspace_members m
          WHERE m.workspace_id = w.id AND m.user_id = p_actor_user_id
        )
      )
  ) THEN
    RAISE EXCEPTION 'workspace access denied' USING ERRCODE = '42501';
  END IF;

  IF job_row.status <> 'failed' THEN
    RETURN jsonb_build_object('status', 'not_retryable', 'job_status', job_row.status);
  END IF;

  SELECT l.next_followup_at, l.stage, l.merged_into_lead_id, w.status AS workspace_status,
    COALESCE(assignee.user_id, w.owner_user_id) AS recipient_user_id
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
    AND l.workspace_id = job_row.workspace_id
  FOR UPDATE OF l;

  IF NOT FOUND
    OR lead_row.next_followup_at IS DISTINCT FROM job_row.due_at
    OR lead_row.stage IN ('won','lost')
    OR lead_row.merged_into_lead_id IS NOT NULL
    OR lead_row.workspace_status IS DISTINCT FROM 'active'
    OR lead_row.recipient_user_id IS DISTINCT FROM job_row.recipient_user_id THEN
    RETURN jsonb_build_object('status', 'stale');
  END IF;

  PERFORM set_config('app.crm_followup_actor_user_id', p_actor_user_id, true);

  UPDATE public.crm_followup_reminder_jobs
  SET status = 'pending',
      attempts = 0,
      available_at = now(),
      lease_token = NULL,
      lease_expires_at = NULL,
      completed_at = NULL,
      updated_at = now()
  WHERE id = p_job_id AND status = 'failed';

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_retryable');
  END IF;

  RETURN jsonb_build_object(
    'status', 'queued',
    'job_id', p_job_id,
    'available_at', now()
  );
END
$function$;

REVOKE ALL ON FUNCTION public.app_request_crm_followup_job_retry(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_request_crm_followup_job_retry(uuid, text) TO app_preview_runtime;

COMMENT ON TABLE public.crm_followup_reminder_job_events IS
  'Append-only workspace-scoped lifecycle audit for internal CRM follow-up queue jobs.';
COMMENT ON FUNCTION public.app_request_crm_followup_job_retry(uuid, text) IS
  'Requeues only a failed reminder whose CRM follow-up is still current; the caller must enforce crm.write.';
