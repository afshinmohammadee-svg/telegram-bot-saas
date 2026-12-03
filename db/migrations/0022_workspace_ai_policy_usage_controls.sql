-- 0022: workspace AI policy, capability switches, and atomic usage accounting.
-- Additive Preview foundation. Does not alter subscriptions, catalog data, or Production.

BEGIN;

ALTER TABLE workspace_ai_settings
  ADD COLUMN IF NOT EXISTS allowed_profile_types text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS allowed_topics text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS catalog_answers_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS price_comparison_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS out_of_scope_behavior text NOT NULL DEFAULT 'handoff';

ALTER TABLE workspace_ai_settings
  DROP CONSTRAINT IF EXISTS workspace_ai_settings_out_of_scope_behavior_check;
ALTER TABLE workspace_ai_settings
  ADD CONSTRAINT workspace_ai_settings_out_of_scope_behavior_check
  CHECK (out_of_scope_behavior IN ('handoff','no_reply'));

ALTER TABLE workspace_ai_settings
  DROP CONSTRAINT IF EXISTS workspace_ai_settings_allowed_profile_types_check;
ALTER TABLE workspace_ai_settings
  ADD CONSTRAINT workspace_ai_settings_allowed_profile_types_check
  CHECK (allowed_profile_types <@ ARRAY['insurance','services','products']::text[]);

-- A single row per workspace and UTC day is the concurrency-safe quota counter.
-- The plan entitlement remains authoritative; this table only records consumption.
CREATE TABLE IF NOT EXISTS workspace_ai_usage_daily (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  inbound_messages integer NOT NULL DEFAULT 0 CHECK (inbound_messages >= 0),
  model_requests integer NOT NULL DEFAULT 0 CHECK (model_requests >= 0),
  input_characters bigint NOT NULL DEFAULT 0 CHECK (input_characters >= 0),
  output_characters bigint NOT NULL DEFAULT 0 CHECK (output_characters >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_workspace_ai_usage_daily_date
  ON workspace_ai_usage_daily(usage_date DESC);

-- Auditable per-request ledger. No message bodies, prompts, credentials, or PII.
CREATE TABLE IF NOT EXISTS workspace_ai_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES channel_conversations(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('telegram','instagram','internal_test')),
  usage_date date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  event_type text NOT NULL CHECK (event_type IN ('message_accepted','model_request','quota_blocked','feature_blocked')),
  input_characters integer NOT NULL DEFAULT 0 CHECK (input_characters >= 0),
  output_characters integer NOT NULL DEFAULT 0 CHECK (output_characters >= 0),
  reason_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workspace_ai_usage_events_workspace_recent
  ON workspace_ai_usage_events(workspace_id, created_at DESC);

COMMIT;
