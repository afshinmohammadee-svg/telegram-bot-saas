-- Align legacy operator RLS fallback with the least-privilege defaults shown by the Worker UI.
-- Unversioned operator records are read-only unless an owner explicitly saves versioned permissions.
CREATE OR REPLACE FUNCTION public.app_has_workspace_permission(target_workspace_id uuid, permission_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.workspaces w
      WHERE w.id = target_workspace_id
        AND w.owner_user_id = public.app_current_context()->>'user_id'
    )
    OR EXISTS (
      SELECT 1
      FROM public.workspace_members m
      WHERE m.workspace_id = target_workspace_id
        AND m.user_id = public.app_current_context()->>'user_id'
        AND (
          m.role IN ('owner', 'admin')
          OR (
            m.role = 'operator'
            AND (
              (
                COALESCE(m.permissions, '{}'::jsonb)->'version' = '1'::jsonb
                AND COALESCE(m.permissions, '{}'::jsonb)->permission_key = 'true'::jsonb
              )
              OR (
                COALESCE(m.permissions, '{}'::jsonb)->'version' IS DISTINCT FROM '1'::jsonb
                AND permission_key = ANY(ARRAY[
                  'inbox.read',
                  'customers.read',
                  'crm.read',
                  'orders.read',
                  'reservations.read',
                  'storefront_requests.read'
                ]::text[])
              )
            )
          )
        )
      )
    )
$$;

REVOKE ALL ON FUNCTION public.app_has_workspace_permission(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_has_workspace_permission(uuid, text) TO app_preview_runtime;
