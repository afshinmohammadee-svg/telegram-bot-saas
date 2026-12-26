-- Keep the latest subscription lookup and admin subscription listing index-backed.
CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_workspace_created
  ON public.workspace_subscriptions(workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_created
  ON public.workspace_subscriptions(created_at DESC);
