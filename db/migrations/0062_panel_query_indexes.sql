-- Panel query indexes: overview, business-data, workspace resolution.
-- Every business-data read/write picks the latest bot per workspace
-- (ORDER BY updated_at DESC LIMIT 1); existing bots indexes order by
-- created_at, so the planner could not use them for that sort.
CREATE INDEX IF NOT EXISTS idx_bots_workspace_updated
  ON public.bots(workspace_id, updated_at DESC)
  WHERE workspace_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bots_owner_updated_unassigned
  ON public.bots(owner_id, updated_at DESC)
  WHERE workspace_id IS NULL;

-- Legacy inbox branches of /api/overview (top-10 by last_message_at,
-- open counts, last message per conversation, visitors by last_seen_at).
CREATE INDEX IF NOT EXISTS idx_conversations_bot_last_message
  ON public.conversations(bot_id, last_message_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_conversations_bot_open
  ON public.conversations(bot_id)
  WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON public.messages(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_visitors_bot_last_seen
  ON public.bot_visitors(bot_id, last_seen_at DESC NULLS LAST);

-- Channel inbox open count in /api/overview.
CREATE INDEX IF NOT EXISTS idx_channel_conversations_workspace_open
  ON public.channel_conversations(workspace_id, last_message_at DESC NULLS LAST)
  WHERE status = 'open';

-- Workspace resolution reads role/permissions by user; cover them so the
-- membership lookup is index-only.
CREATE INDEX IF NOT EXISTS idx_workspace_members_user_covering
  ON public.workspace_members(user_id, workspace_id)
  INCLUDE (role, permissions);
