-- Do not cancel a live lease from a competing cron tick.
-- Active workers revalidate and cancel stale leads under a row lock; expired leases are reclaimed here.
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
  WHERE (j.status = 'pending'
      OR (j.status = 'processing' AND j.lease_expires_at <= now()))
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

REVOKE ALL ON FUNCTION public.app_claim_due_crm_followup_jobs(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_claim_due_crm_followup_jobs(integer) TO app_preview_runtime;
