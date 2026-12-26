-- Workspace-scoped operating policy for internal CRM follow-up reminders.
-- Defaults preserve current behavior: enabled, all weekdays, all-day window,
-- with conservative per-workspace queue and processing limits.
CREATE TABLE public.crm_followup_reminder_settings (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  timezone text NOT NULL DEFAULT 'Asia/Tehran',
  window_start time,
  window_end time,
  allowed_weekdays smallint[] NOT NULL DEFAULT ARRAY[1,2,3,4,5,6,7]::smallint[],
  daily_limit integer NOT NULL DEFAULT 100 CHECK (daily_limit BETWEEN 1 AND 1000),
  pending_limit integer NOT NULL DEFAULT 250 CHECK (pending_limit BETWEEN 10 AND 5000),
  per_minute_limit integer NOT NULL DEFAULT 5 CHECK (per_minute_limit BETWEEN 1 AND 20),
  updated_by text REFERENCES public."user"(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (window_start IS NULL AND window_end IS NULL)
    OR (window_start IS NOT NULL AND window_end IS NOT NULL AND window_start < window_end)
  ),
  CHECK (
    cardinality(allowed_weekdays) BETWEEN 1 AND 7
    AND allowed_weekdays <@ ARRAY[1,2,3,4,5,6,7]::smallint[]
  )
);

INSERT INTO public.crm_followup_reminder_settings (workspace_id, timezone)
SELECT w.id, CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = w.timezone)
  THEN w.timezone ELSE 'Asia/Tehran' END
FROM public.workspaces w
ON CONFLICT (workspace_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.app_seed_crm_followup_reminder_settings()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  INSERT INTO public.crm_followup_reminder_settings (workspace_id, timezone)
  VALUES (NEW.id, CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = NEW.timezone)
    THEN NEW.timezone ELSE 'Asia/Tehran' END)
  ON CONFLICT (workspace_id) DO NOTHING;
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION public.app_seed_crm_followup_reminder_settings() FROM PUBLIC;

CREATE TRIGGER workspaces_seed_crm_followup_reminder_settings
AFTER INSERT ON public.workspaces
FOR EACH ROW EXECUTE FUNCTION public.app_seed_crm_followup_reminder_settings();

CREATE TABLE public.crm_followup_reminder_policy_counters (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  local_day date NOT NULL,
  daily_claims integer NOT NULL DEFAULT 0 CHECK (daily_claims >= 0),
  minute_bucket timestamptz NOT NULL,
  minute_claims integer NOT NULL DEFAULT 0 CHECK (minute_claims >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE public.crm_followup_reminder_policy_counters FROM PUBLIC, app_preview_runtime;

REVOKE ALL ON TABLE public.crm_followup_reminder_settings FROM PUBLIC, app_preview_runtime;

CREATE OR REPLACE FUNCTION public.app_get_crm_followup_reminder_settings(
  p_workspace_id uuid,
  p_actor_user_id text
)
RETURNS TABLE (
  enabled boolean,
  timezone text,
  window_start time,
  window_end time,
  allowed_weekdays smallint[],
  daily_limit integer,
  pending_limit integer,
  per_minute_limit integer,
  updated_at timestamptz,
  updated_by text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF p_workspace_id IS NULL OR p_actor_user_id IS NULL OR p_actor_user_id = '' THEN
    RAISE EXCEPTION 'workspace and actor are required' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.workspaces w
    WHERE w.id = p_workspace_id
      AND (
        w.owner_user_id = p_actor_user_id
        OR EXISTS (
          SELECT 1 FROM public.workspace_members m
          WHERE m.workspace_id = w.id AND m.user_id = p_actor_user_id
            AND (
              m.role IN ('owner','admin')
              OR (
                m.role = 'operator'
                AND (
                  (m.permissions->'version' = '1'::jsonb AND m.permissions->'crm.read' = 'true'::jsonb)
                  OR (m.permissions->'version' IS DISTINCT FROM '1'::jsonb)
                )
              )
            )
        )
      )
  ) THEN
    RAISE EXCEPTION 'workspace access denied' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT s.enabled, s.timezone, s.window_start, s.window_end, s.allowed_weekdays,
    s.daily_limit, s.pending_limit, s.per_minute_limit, s.updated_at, s.updated_by
  FROM public.crm_followup_reminder_settings s
  WHERE s.workspace_id = p_workspace_id;
END
$function$;

CREATE OR REPLACE FUNCTION public.app_update_crm_followup_reminder_settings(
  p_workspace_id uuid,
  p_actor_user_id text,
  p_enabled boolean,
  p_timezone text,
  p_window_start time,
  p_window_end time,
  p_allowed_weekdays smallint[],
  p_daily_limit integer,
  p_pending_limit integer,
  p_per_minute_limit integer
)
RETURNS TABLE (
  enabled boolean,
  timezone text,
  window_start time,
  window_end time,
  allowed_weekdays smallint[],
  daily_limit integer,
  pending_limit integer,
  per_minute_limit integer,
  updated_at timestamptz,
  updated_by text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  normalized_days smallint[];
BEGIN
  IF p_workspace_id IS NULL OR p_actor_user_id IS NULL OR p_actor_user_id = '' THEN
    RAISE EXCEPTION 'workspace and actor are required' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.workspaces w
    WHERE w.id = p_workspace_id
      AND (
        w.owner_user_id = p_actor_user_id
        OR EXISTS (
          SELECT 1 FROM public.workspace_members m
          WHERE m.workspace_id = w.id AND m.user_id = p_actor_user_id
            AND (
              m.role IN ('owner','admin')
              OR (
                m.role = 'operator'
                AND m.permissions->'version' = '1'::jsonb
                AND m.permissions->'crm.write' = 'true'::jsonb
              )
            )
        )
      )
  ) THEN
    RAISE EXCEPTION 'workspace write access denied' USING ERRCODE = '42501';
  END IF;

  IF p_enabled IS NULL OR p_timezone IS NULL OR length(p_timezone) > 80
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone) THEN
    RAISE EXCEPTION 'A valid IANA timezone is required' USING ERRCODE = '22023';
  END IF;

  IF (p_window_start IS NULL) <> (p_window_end IS NULL)
    OR (p_window_start IS NOT NULL AND p_window_start >= p_window_end) THEN
    RAISE EXCEPTION 'Time window must be all-day or a same-day start before end' USING ERRCODE = '22023';
  END IF;

  SELECT array_agg(day_value ORDER BY day_value)
  INTO normalized_days
  FROM (SELECT DISTINCT unnest(COALESCE(p_allowed_weekdays, ARRAY[]::smallint[])) AS day_value) days
  WHERE day_value BETWEEN 1 AND 7;

  IF normalized_days IS NULL OR cardinality(normalized_days) < 1
    OR cardinality(normalized_days) > 7
    OR p_daily_limit NOT BETWEEN 1 AND 1000
    OR p_pending_limit NOT BETWEEN 10 AND 5000
    OR p_per_minute_limit NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Reminder policy values are outside allowed limits' USING ERRCODE = '22023';
  END IF;

  -- Serialize policy changes with enqueue/claim trigger checks for this workspace.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));

  INSERT INTO public.crm_followup_reminder_settings AS current_settings
    (workspace_id, enabled, timezone, window_start, window_end, allowed_weekdays,
     daily_limit, pending_limit, per_minute_limit, updated_by, updated_at)
  VALUES
    (p_workspace_id, p_enabled, p_timezone, p_window_start, p_window_end, normalized_days,
     p_daily_limit, p_pending_limit, p_per_minute_limit, p_actor_user_id, now())
  ON CONFLICT (workspace_id) DO UPDATE SET
    enabled = EXCLUDED.enabled,
    timezone = EXCLUDED.timezone,
    window_start = EXCLUDED.window_start,
    window_end = EXCLUDED.window_end,
    allowed_weekdays = EXCLUDED.allowed_weekdays,
    daily_limit = EXCLUDED.daily_limit,
    pending_limit = EXCLUDED.pending_limit,
    per_minute_limit = EXCLUDED.per_minute_limit,
    updated_by = EXCLUDED.updated_by,
    updated_at = now();

  RETURN QUERY
  SELECT s.enabled, s.timezone, s.window_start, s.window_end, s.allowed_weekdays,
    s.daily_limit, s.pending_limit, s.per_minute_limit, s.updated_at, s.updated_by
  FROM public.crm_followup_reminder_settings s
  WHERE s.workspace_id = p_workspace_id;
END
$function$;

REVOKE ALL ON FUNCTION public.app_get_crm_followup_reminder_settings(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_update_crm_followup_reminder_settings(uuid, text, boolean, text, time, time, smallint[], integer, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_get_crm_followup_reminder_settings(uuid, text) TO app_preview_runtime;
GRANT EXECUTE ON FUNCTION public.app_update_crm_followup_reminder_settings(uuid, text, boolean, text, time, time, smallint[], integer, integer, integer) TO app_preview_runtime;

CREATE OR REPLACE FUNCTION public.app_gate_crm_followup_reminder_job()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  policy public.crm_followup_reminder_settings%ROWTYPE;
  local_now timestamp;
  active_jobs integer;
  counter_workspace_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT pg_try_advisory_xact_lock(hashtextextended(NEW.workspace_id::text, 0)) THEN
      RETURN NULL;
    END IF;

    SELECT * INTO policy
    FROM public.crm_followup_reminder_settings s
    WHERE s.workspace_id = NEW.workspace_id
    FOR SHARE;

    IF NOT FOUND THEN
      SELECT w.timezone INTO policy.timezone
      FROM public.workspaces w WHERE w.id = NEW.workspace_id;
      policy.enabled := true;
      policy.pending_limit := 250;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = policy.timezone) THEN
      policy.timezone := 'Asia/Tehran';
    END IF;

    IF policy.enabled IS DISTINCT FROM true THEN
      RETURN NULL;
    END IF;

    SELECT count(*)::integer INTO active_jobs
    FROM public.crm_followup_reminder_jobs j
    WHERE j.workspace_id = NEW.workspace_id
      AND j.status IN ('pending','processing');

    IF active_jobs >= COALESCE(policy.pending_limit, 250) THEN
      RETURN NULL;
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.status = 'processing'
    AND (OLD.status IS DISTINCT FROM NEW.status OR NEW.attempts > OLD.attempts) THEN
    IF NOT pg_try_advisory_xact_lock(hashtextextended(NEW.workspace_id::text, 0)) THEN
      RETURN NULL;
    END IF;

    SELECT * INTO policy
    FROM public.crm_followup_reminder_settings s
    WHERE s.workspace_id = NEW.workspace_id
    FOR SHARE;

    IF NOT FOUND THEN
      SELECT w.timezone INTO policy.timezone
      FROM public.workspaces w WHERE w.id = NEW.workspace_id;
      policy.enabled := true;
      policy.allowed_weekdays := ARRAY[1,2,3,4,5,6,7]::smallint[];
      policy.daily_limit := 100;
      policy.per_minute_limit := 5;
    END IF;

    IF policy.enabled IS DISTINCT FROM true THEN
      RETURN NULL;
    END IF;

    local_now := now() AT TIME ZONE COALESCE(NULLIF(policy.timezone,''), 'Asia/Tehran');

    IF NOT (EXTRACT(ISODOW FROM local_now)::smallint = ANY(COALESCE(policy.allowed_weekdays, ARRAY[1,2,3,4,5,6,7]::smallint[]))) THEN
      RETURN NULL;
    END IF;

    IF policy.window_start IS NOT NULL AND (
      local_now::time < policy.window_start OR local_now::time >= policy.window_end
    ) THEN
      RETURN NULL;
    END IF;

    -- Atomically consume one per-workspace daily and per-minute slot.
    -- The advisory lock above serializes concurrent scheduler ticks for this Workspace.
    INSERT INTO public.crm_followup_reminder_policy_counters AS current_counter
      (workspace_id, local_day, daily_claims, minute_bucket, minute_claims, updated_at)
    VALUES (
      NEW.workspace_id,
      (local_now)::date,
      1,
      date_trunc('minute', now()),
      1,
      now()
    )
    ON CONFLICT (workspace_id) DO UPDATE SET
      local_day = EXCLUDED.local_day,
      daily_claims = CASE
        WHEN current_counter.local_day = EXCLUDED.local_day THEN current_counter.daily_claims + 1
        ELSE 1
      END,
      minute_bucket = EXCLUDED.minute_bucket,
      minute_claims = CASE
        WHEN current_counter.minute_bucket = EXCLUDED.minute_bucket THEN current_counter.minute_claims + 1
        ELSE 1
      END,
      updated_at = now()
    WHERE
      (current_counter.local_day IS DISTINCT FROM EXCLUDED.local_day
        OR current_counter.daily_claims < COALESCE(policy.daily_limit, 100))
      AND
      (current_counter.minute_bucket IS DISTINCT FROM EXCLUDED.minute_bucket
        OR current_counter.minute_claims < COALESCE(policy.per_minute_limit, 5))
    RETURNING workspace_id INTO counter_workspace_id;

    IF counter_workspace_id IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;

  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION public.app_gate_crm_followup_reminder_job() FROM PUBLIC;

CREATE TRIGGER crm_followup_reminder_job_policy_gate
BEFORE INSERT OR UPDATE OF status, attempts
ON public.crm_followup_reminder_jobs
FOR EACH ROW EXECUTE FUNCTION public.app_gate_crm_followup_reminder_job();

CREATE INDEX crm_followup_reminder_job_events_workspace_type_created_idx
  ON public.crm_followup_reminder_job_events (workspace_id, event_type, created_at DESC);

COMMENT ON TABLE public.crm_followup_reminder_settings IS
  'Workspace-level pause, IANA timezone, allowed weekdays/time window, daily quota, backlog cap, and per-minute claim limit for internal CRM reminders.';
COMMENT ON FUNCTION public.app_gate_crm_followup_reminder_job() IS
  'Enforces workspace pause, time windows, daily quotas, per-minute claim limits, and pending queue caps without exposing queue tables to the runtime role.';
