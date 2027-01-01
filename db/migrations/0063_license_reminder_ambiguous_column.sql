-- Fix "column reference subscription_id is ambiguous" (42702) in the
-- license reminder claim: RETURNS TABLE output names (subscription_id,
-- workspace_id, plan_name, ...) collide with table columns inside the
-- plpgsql body (ON CONFLICT / RETURNING), so the every-minute cron
-- errored and no reminder was ever claimed. #variable_conflict use_column
-- resolves bare names to columns; every output reference in the body is
-- already qualified (c./d.), so behaviour is otherwise identical.
CREATE OR REPLACE FUNCTION public.app_claim_due_license_reminders()
RETURNS TABLE(
  reminder_id uuid,
  subscription_id uuid,
  workspace_id uuid,
  owner_user_id text,
  workspace_name text,
  plan_name text,
  days_left integer,
  expires_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
#variable_conflict use_column
DECLARE
  today date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT s.id AS sub_id, s.workspace_id AS ws_id, w.owner_user_id AS owner_id,
           w.name AS ws_name, p.name AS plan_name,
           ((s.current_period_ends_at AT TIME ZONE 'UTC')::date - today) AS days_left,
           s.current_period_ends_at AS ends_at
    FROM public.workspace_subscriptions s
    JOIN public.workspaces w ON w.id = s.workspace_id
    JOIN public.license_plans p ON p.id = s.plan_id
    WHERE s.status IN ('trialing','active')
      AND s.current_period_ends_at IS NOT NULL
      AND (s.current_period_ends_at AT TIME ZONE 'UTC')::date IN (today + 30, today + 7, today + 1)
      AND w.owner_user_id IS NOT NULL
    ORDER BY s.current_period_ends_at ASC
    LIMIT 500
  ),
  claimed AS (
    INSERT INTO public.subscription_reminder_log
      (subscription_id, workspace_id, reminder_days, scheduled_for)
    SELECT d.sub_id, d.ws_id, d.days_left, today FROM due d
    ON CONFLICT (subscription_id, reminder_days, scheduled_for) DO NOTHING
    RETURNING id, subscription_id
  ),
  notified AS (
    INSERT INTO public.notifications (user_id, kind, title, body, scheduled_for, sent_at)
    SELECT d.owner_id, 'license_expiry',
           'یادآوری تمدید اشتراک',
           'فقط ' || d.days_left || ' روز تا پایان اشتراک «' || d.plan_name ||
             '» فضای کاری «' || d.ws_name || '» باقی مانده است. تاریخ انقضا: ' ||
             to_char(d.ends_at AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD'),
           now(), now()
    FROM due d JOIN claimed c ON c.subscription_id = d.sub_id
    RETURNING id
  )
  SELECT c.id, d.sub_id, d.ws_id, d.owner_id, d.ws_name, d.plan_name,
         d.days_left, d.ends_at
  FROM due d JOIN claimed c ON c.subscription_id = d.sub_id;
END;
$$;
REVOKE ALL ON FUNCTION public.app_claim_due_license_reminders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_claim_due_license_reminders() TO app_preview_runtime;
