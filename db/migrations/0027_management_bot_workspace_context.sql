-- Central management bot: persistent workspace selection and first-run onboarding state.
-- Additive, idempotent, and safe for the Cloudflare Preview branch.
ALTER TABLE public.management_channel_accounts
  ADD COLUMN IF NOT EXISTS active_workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS onboarding_step text,
  ADD COLUMN IF NOT EXISTS onboarding_draft jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS management_channel_accounts_active_workspace_idx
  ON public.management_channel_accounts(active_workspace_id)
  WHERE active_workspace_id IS NOT NULL;
