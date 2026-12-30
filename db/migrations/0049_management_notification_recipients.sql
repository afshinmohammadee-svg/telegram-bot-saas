-- Owner notification for new reservations/orders was silently dropped:
-- notifyManagementWorkspace joined management_channel_accounts under the
-- customer's public-bot RLS context, where the owner's row is invisible
-- (management_channel_accounts_read only allows own user_id or the sender),
-- so the recipient list was always empty.
-- This SECURITY DEFINER function returns only the linked management
-- recipients of one workspace (owner + owner/admin/manager members).
CREATE OR REPLACE FUNCTION public.app_management_notification_recipients(target_workspace_id uuid)
RETURNS TABLE(platform text, external_chat_id text, encrypted_token text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT DISTINCT m.platform, m.external_chat_id, i.encrypted_token
  FROM public.workspaces w
  JOIN (
    SELECT w2.owner_user_id AS user_id FROM public.workspaces w2 WHERE w2.id = target_workspace_id
    UNION
    SELECT wm.user_id FROM public.workspace_members wm
    WHERE wm.workspace_id = target_workspace_id AND wm.role IN ('owner','admin','manager')
  ) users ON true
  JOIN public.management_channel_accounts m ON m.user_id = users.user_id
  JOIN public.central_bot_integrations i ON i.platform = m.platform AND i.status = 'active'
  WHERE w.id = target_workspace_id
$$;
REVOKE ALL ON FUNCTION public.app_management_notification_recipients(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_management_notification_recipients(uuid) TO app_preview_runtime;
