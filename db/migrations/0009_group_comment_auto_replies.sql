ALTER TABLE public.workspace_ai_settings
  ADD COLUMN IF NOT EXISTS auto_reply_group_messages boolean NOT NULL DEFAULT false;
