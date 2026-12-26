-- 0015: persist actual Workers AI token usage for workspace-level reporting.
-- Additive only; apply on Neon Preview after the matching Worker is ready.
ALTER TABLE public.workspace_ai_usage_daily
  ADD COLUMN prompt_tokens bigint NOT NULL DEFAULT 0,
  ADD COLUMN completion_tokens bigint NOT NULL DEFAULT 0;

ALTER TABLE public.workspace_ai_usage_events
  ADD COLUMN prompt_tokens integer NOT NULL DEFAULT 0,
  ADD COLUMN completion_tokens integer NOT NULL DEFAULT 0;
