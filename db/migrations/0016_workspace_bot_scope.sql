-- 0016: attach Telegram bots to workspaces without moving legacy records.
-- Additive and backward-compatible: existing bots remain user-owned until explicitly assigned.
-- Apply only to the dedicated Cloudflare Preview database after review.

ALTER TABLE bots
  ADD COLUMN IF NOT EXISTS workspace_id uuid
  REFERENCES workspaces(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_bots_workspace_created
  ON bots(workspace_id, created_at DESC)
  WHERE workspace_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bots_owner_workspace
  ON bots(owner_id, workspace_id)
  WHERE workspace_id IS NOT NULL;

COMMENT ON COLUMN bots.workspace_id IS
  'Workspace tenancy scope; NULL preserves legacy user-owned bot records during migration.';
