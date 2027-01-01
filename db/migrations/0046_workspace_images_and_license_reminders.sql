-- Ported from production branch: object-storage menu images
-- (db/migrations/0011_bot_images.sql) and license expiry reminders
-- (api/cron/license-reminders.ts + license_reminder_log), adapted to the
-- redesign workspace/subscription schema with RLS tenant isolation.

CREATE TABLE IF NOT EXISTS public.workspace_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  object_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  sha256 text NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_images_workspace_idx
  ON public.workspace_images (workspace_id, created_at DESC);

ALTER TABLE public.workspace_images ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_images_read ON public.workspace_images;
CREATE POLICY workspace_images_read ON public.workspace_images FOR SELECT
  USING (public.app_can_access_workspace_private(workspace_id));
DROP POLICY IF EXISTS workspace_images_write ON public.workspace_images;
CREATE POLICY workspace_images_write ON public.workspace_images FOR ALL
  USING (public.app_can_manage_workspace(workspace_id))
  WITH CHECK (public.app_can_manage_workspace(workspace_id));
REVOKE ALL ON TABLE public.workspace_images FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON TABLE public.workspace_images TO app_preview_runtime;

-- Menu/catalog images are shown on the public storefront, so serving one by
-- its unguessable id is public; upload/delete stay workspace-scoped above.
CREATE OR REPLACE FUNCTION public.app_get_workspace_image(target_image_id uuid)
RETURNS TABLE(object_key text, mime_type text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT i.object_key, i.mime_type
  FROM public.workspace_images i
  WHERE i.id = target_image_id
$$;
REVOKE ALL ON FUNCTION public.app_get_workspace_image(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_get_workspace_image(uuid) TO app_preview_runtime;

-- Idempotency log for subscription expiry reminders (30/7/1 days before
-- current_period_ends_at), mirroring production license_reminder_log.
CREATE TABLE IF NOT EXISTS public.subscription_reminder_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES public.workspace_subscriptions(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  reminder_days integer NOT NULL CHECK (reminder_days IN (30, 7, 1)),
  scheduled_for date NOT NULL,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, reminder_days, scheduled_for)
);
ALTER TABLE public.subscription_reminder_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscription_reminder_log_scope ON public.subscription_reminder_log;
CREATE POLICY subscription_reminder_log_scope ON public.subscription_reminder_log FOR ALL
  USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());
REVOKE ALL ON TABLE public.subscription_reminder_log FROM PUBLIC;

-- Claim due reminders atomically: inserts the log row (unique constraint
-- makes concurrent/duplicate cron runs no-ops) and the in-app notification,
-- then returns rows the Worker should announce via the management bot.
-- SECURITY DEFINER because the scheduler runs without a user RLS context.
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

-- Release a claim when the management-bot send fails, so the next cron run
-- retries instead of the reminder being silently lost.
CREATE OR REPLACE FUNCTION public.app_release_license_reminder(target_reminder_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  DELETE FROM public.subscription_reminder_log
  WHERE id = target_reminder_id AND sent_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.app_release_license_reminder(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_release_license_reminder(uuid) TO app_preview_runtime;

CREATE OR REPLACE FUNCTION public.app_mark_license_reminder_sent(target_reminder_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  UPDATE public.subscription_reminder_log SET sent_at = now()
  WHERE id = target_reminder_id
$$;
REVOKE ALL ON FUNCTION public.app_mark_license_reminder_sent(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_mark_license_reminder_sent(uuid) TO app_preview_runtime;
