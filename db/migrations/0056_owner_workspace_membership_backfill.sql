-- 0056: owner membership backfill.
-- Signup/bootstrap created workspaces (owner_user_id) without a matching
-- workspace_members row, so membership-only checks treated owners as
-- non-members. The worker now self-heals on login/overview; this backfills
-- every existing workspace at once. Idempotent.
INSERT INTO public.workspace_members (workspace_id, user_id, role, permissions, invited_by)
SELECT w.id, w.owner_user_id, 'owner', '{}'::jsonb, w.owner_user_id
FROM public.workspaces w
WHERE w.owner_user_id IS NOT NULL
ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'owner'
WHERE public.workspace_members.role <> 'owner'
  AND EXISTS (
    SELECT 1 FROM public.workspaces ow
    WHERE ow.id = public.workspace_members.workspace_id
      AND ow.owner_user_id = public.workspace_members.user_id
  );
