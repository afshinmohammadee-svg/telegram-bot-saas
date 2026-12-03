-- Canonical channel storage. Existing Telegram tables remain untouched for backward compatibility.
BEGIN;

CREATE TABLE IF NOT EXISTS channel_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('telegram','instagram','bale')),
  external_account_id text NOT NULL,
  display_name text,
  credentials_ciphertext text NOT NULL,
  webhook_secret_hash text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','paused','error')),
  last_error text,
  connected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, channel, external_account_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_accounts_workspace_status
  ON channel_accounts(workspace_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS channel_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('telegram','instagram','bale')),
  external_customer_id text NOT NULL,
  username text,
  display_name text,
  first_name text,
  last_name text,
  language_code text,
  avatar_url text,
  identity_key text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, channel, external_customer_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_contacts_workspace_seen
  ON channel_contacts(workspace_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_contacts_identity
  ON channel_contacts(workspace_id, identity_key) WHERE identity_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS channel_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel_account_id uuid NOT NULL REFERENCES channel_accounts(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES channel_contacts(id) ON DELETE CASCADE,
  external_conversation_id text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','pending')),
  unread_count integer NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_message_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel_account_id, external_conversation_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_conversations_workspace_last_message
  ON channel_conversations(workspace_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS channel_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES channel_conversations(id) ON DELETE CASCADE,
  external_message_id text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  sender_type text NOT NULL CHECK (sender_type IN ('customer','operator','system','assistant')),
  text_body text,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivery_status text NOT NULL DEFAULT 'received' CHECK (delivery_status IN ('received','queued','sent','failed')),
  error_message text,
  occurred_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, external_message_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_messages_conversation_created
  ON channel_messages(conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS channel_webhook_events (
  id bigserial PRIMARY KEY,
  channel_account_id uuid NOT NULL REFERENCES channel_accounts(id) ON DELETE CASCADE,
  external_event_id text NOT NULL,
  payload_hash text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processing_error text,
  UNIQUE (channel_account_id, external_event_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_webhook_events_pending
  ON channel_webhook_events(received_at) WHERE processed_at IS NULL;

-- Register existing workspace-owned Telegram bots without changing their legacy records.
INSERT INTO channel_accounts
  (workspace_id,channel,external_account_id,display_name,credentials_ciphertext,webhook_secret_hash,status,connected_at)
SELECT b.workspace_id,'telegram',b.telegram_bot_id::text,b.display_name,s.encrypted_token,b.webhook_secret_hash,'active',b.connected_at
FROM bots b
JOIN bot_secrets s ON s.bot_id=b.id
WHERE b.workspace_id IS NOT NULL
  AND b.telegram_bot_id IS NOT NULL
  AND b.status::text='active'
ON CONFLICT (workspace_id,channel,external_account_id) DO NOTHING;

COMMENT ON TABLE channel_accounts IS 'Workspace-scoped external channel accounts; credentials_ciphertext must contain application-encrypted JSON.';
COMMENT ON TABLE channel_contacts IS 'Channel-scoped customer identities. Cross-channel identity linking is explicit via identity_key only.';
COMMENT ON TABLE channel_conversations IS 'Canonical conversations independent of legacy Telegram conversation storage.';
COMMENT ON TABLE channel_messages IS 'Canonical messages and delivery receipts for all supported channels.';

COMMIT;
