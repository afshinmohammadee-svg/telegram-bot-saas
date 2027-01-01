-- Extend resumable onboarding progress for the salon-first and bot-choice wizard.
ALTER TABLE public.workspace_setup_progress
  DROP CONSTRAINT IF EXISTS workspace_setup_progress_current_step_check;
ALTER TABLE public.workspace_setup_progress
  ADD CONSTRAINT workspace_setup_progress_current_step_check CHECK (current_step BETWEEN 0 AND 7);
