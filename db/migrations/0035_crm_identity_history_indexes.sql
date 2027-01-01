-- Index identity-to-conversation lookups used by CRM list and profile history.
CREATE INDEX IF NOT EXISTS idx_channel_conversations_workspace_contact_last_message
  ON public.channel_conversations(workspace_id,contact_id,last_message_at DESC)
  WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_visitor_last_message
  ON public.conversations(visitor_id,last_message_at DESC)
  WHERE visitor_id IS NOT NULL;
