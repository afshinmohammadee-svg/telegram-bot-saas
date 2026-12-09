-- Persist resumable first-run setup drafts per workspace.
CREATE TABLE IF NOT EXISTS public.workspace_setup_progress (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  current_step integer NOT NULL DEFAULT 0 CHECK (current_step BETWEEN 0 AND 5),
  draft jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(draft) = 'object'),
  completed_steps text[] NOT NULL DEFAULT ARRAY[]::text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.workspace_setup_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_setup_progress_scope ON public.workspace_setup_progress;
CREATE POLICY workspace_setup_progress_scope
  ON public.workspace_setup_progress
  FOR ALL
  USING (public.app_can_manage_workspace(workspace_id))
  WITH CHECK (public.app_can_manage_workspace(workspace_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_setup_progress TO app_preview_runtime;
