-- 0019: canonical inbox assignment and human-handoff controls.
-- Additive only; preserve existing messages and conversation state.
BEGIN;

ALTER TABLE channel_conversations
  ADD COLUMN IF NOT EXISTS assigned_to_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ai_paused boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS handoff_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS handoff_reason text,
  ADD COLUMN IF NOT EXISTS last_operator_activity_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_channel_conversations_assignee
  ON channel_conversations(workspace_id, assigned_to_user_id, status, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_conversations_handoff_queue
  ON channel_conversations(workspace_id, status, handoff_requested_at DESC)
  WHERE status='pending';

COMMENT ON COLUMN channel_conversations.ai_paused IS
  'When true, automated reply rules must not answer this conversation; human operator owns the next response.';

COMMIT;
