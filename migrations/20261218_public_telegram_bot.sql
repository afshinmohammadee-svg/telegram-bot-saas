-- Shared public Telegram entrypoint. Customers can open a business from one public bot link.
CREATE TABLE IF NOT EXISTS public.public_bot_sessions (
  platform text NOT NULL CHECK (platform IN ('telegram','bale','rubika')),
  external_user_id text NOT NULL,
  external_chat_id text NOT NULL,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  workspace_slug text NOT NULL,
  display_name text,
  username text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (platform, external_user_id)
);

CREATE INDEX IF NOT EXISTS public_bot_sessions_workspace_idx
  ON public.public_bot_sessions(workspace_id, last_seen_at DESC);

ALTER TABLE public.public_bot_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS public_bot_sessions_read ON public.public_bot_sessions;
CREATE POLICY public_bot_sessions_read ON public.public_bot_sessions
  FOR SELECT USING (
    platform = (public.app_current_context()->>'management_platform')
    AND external_user_id = (public.app_current_context()->>'management_external_user_id')
    AND public.app_can_access_management_platform(platform)
  );

DROP POLICY IF EXISTS public_bot_sessions_insert ON public.public_bot_sessions;
CREATE POLICY public_bot_sessions_insert ON public.public_bot_sessions
  FOR INSERT WITH CHECK (
    platform = (public.app_current_context()->>'management_platform')
    AND external_user_id = (public.app_current_context()->>'management_external_user_id')
    AND public.app_can_access_management_platform(platform)
    AND public.app_can_public_storefront_workspace(workspace_id)
    AND workspace_slug = (public.app_current_context()->>'public_slug')
  );

DROP POLICY IF EXISTS public_bot_sessions_update ON public.public_bot_sessions;
CREATE POLICY public_bot_sessions_update ON public.public_bot_sessions
  FOR UPDATE USING (
    platform = (public.app_current_context()->>'management_platform')
    AND external_user_id = (public.app_current_context()->>'management_external_user_id')
    AND public.app_can_access_management_platform(platform)
  ) WITH CHECK (
    platform = (public.app_current_context()->>'management_platform')
    AND external_user_id = (public.app_current_context()->>'management_external_user_id')
    AND public.app_can_access_management_platform(platform)
    AND public.app_can_public_storefront_workspace(workspace_id)
    AND workspace_slug = (public.app_current_context()->>'public_slug')
  );

-- Allow the shared public bot to resolve only the workspace whose slug is in request context.
DROP POLICY IF EXISTS workspaces_public_bot_read ON public.workspaces;
CREATE POLICY workspaces_public_bot_read ON public.workspaces
  FOR SELECT USING (status='active' AND public.app_can_public_storefront_workspace(id));
