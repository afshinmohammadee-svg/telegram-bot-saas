-- 0017: allow multiple workspace-scoped bots per account.
-- The old owner_id UNIQUE constraint enforced the single-bot legacy product model
-- and prevented one owner from connecting a bot in each of multiple workspaces.
-- Preserve the one-unassigned-legacy-bot invariant while allowing scoped bots.

ALTER TABLE bots DROP CONSTRAINT IF EXISTS bots_owner_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_bots_one_unassigned_per_owner
  ON bots(owner_id)
  WHERE workspace_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_bots_workspace_owner_created
  ON bots(workspace_id, owner_id, created_at DESC)
  WHERE workspace_id IS NOT NULL;
