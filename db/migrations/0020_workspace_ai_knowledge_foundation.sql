-- 0020: workspace-scoped AI configuration and knowledge foundation.
-- Additive only; AI remains disabled until explicitly configured.
BEGIN;

CREATE TABLE IF NOT EXISTS workspace_ai_settings (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  provider text NOT NULL DEFAULT 'workers_ai' CHECK (provider IN ('workers_ai','openai_compatible')),
  model text NOT NULL DEFAULT '@cf/meta/llama-3.1-8b-instruct',
  system_prompt text NOT NULL DEFAULT '',
  fallback_behavior text NOT NULL DEFAULT 'handoff' CHECK (fallback_behavior IN ('handoff','rules_only','no_reply')),
  confidence_threshold numeric(4,3) NOT NULL DEFAULT 0.750 CHECK (confidence_threshold >= 0 AND confidence_threshold <= 1),
  updated_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspace_knowledge_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  document_type text NOT NULL DEFAULT 'general' CHECK (document_type IN ('general','insurance_product','service','faq','policy')),
  title text NOT NULL,
  content text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  updated_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(title) BETWEEN 1 AND 180),
  CHECK (length(content) BETWEEN 1 AND 30000)
);
CREATE INDEX IF NOT EXISTS idx_workspace_knowledge_active
  ON workspace_knowledge_documents(workspace_id, status, document_type, updated_at DESC);

CREATE TABLE IF NOT EXISTS workspace_ai_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES channel_conversations(id) ON DELETE SET NULL,
  channel text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('reply','handoff','rules_fallback','no_reply','error')),
  reason_code text NOT NULL,
  model text,
  prompt_tokens integer,
  completion_tokens integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_workspace_ai_decisions_recent
  ON workspace_ai_decisions(workspace_id, created_at DESC);

COMMIT;
