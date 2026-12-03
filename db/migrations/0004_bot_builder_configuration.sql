-- Persist the no-code bot builder configuration without storing secrets in the bot row.
ALTER TABLE public.bots
  ADD COLUMN IF NOT EXISTS template_key text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS business_name text,
  ADD COLUMN IF NOT EXISTS config jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.bots
  ADD CONSTRAINT bots_config_object_check
  CHECK (jsonb_typeof(config) = 'object') NOT VALID;

CREATE INDEX IF NOT EXISTS idx_bots_template_key ON public.bots(template_key);
