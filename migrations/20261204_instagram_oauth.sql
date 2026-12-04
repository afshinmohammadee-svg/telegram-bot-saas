CREATE TABLE IF NOT EXISTS public.instagram_oauth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_hash text NOT NULL UNIQUE,
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started','selecting','completed','failed')),
  credentials_ciphertext text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS instagram_oauth_sessions_user_idx
  ON public.instagram_oauth_sessions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS instagram_oauth_sessions_expiry_idx
  ON public.instagram_oauth_sessions(expires_at);
