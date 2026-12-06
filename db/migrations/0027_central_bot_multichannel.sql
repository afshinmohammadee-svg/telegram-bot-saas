-- 0027: secure, database-backed credentials and identities for the central bots.
CREATE TABLE IF NOT EXISTS public.central_bot_integrations (
  platform text PRIMARY KEY CHECK (platform IN ('telegram','bale','rubika')),
  encrypted_token text NOT NULL,
  bot_external_id text,
  bot_username text,
  bot_first_name text,
  webhook_secret_hash text NOT NULL,
  webhook_url text,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','webhook_pending','active','error')),
  last_error text,
  connected_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.management_channel_accounts (
  platform text NOT NULL CHECK (platform IN ('telegram','bale','rubika')),
  external_user_id text NOT NULL,
  external_chat_id text NOT NULL,
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  username text,
  display_name text,
  linked_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (platform, external_user_id)
);
CREATE INDEX IF NOT EXISTS management_channel_accounts_user_idx
  ON public.management_channel_accounts(user_id,platform);

CREATE TABLE IF NOT EXISTS public.management_channel_updates (
  platform text NOT NULL CHECK (platform IN ('telegram','bale','rubika')),
  update_key text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (platform,update_key)
);
CREATE INDEX IF NOT EXISTS management_channel_updates_received_idx
  ON public.management_channel_updates(received_at);

-- Preserve existing Telegram account links when moving to the cross-platform identity table.
INSERT INTO public.management_channel_accounts
  (platform,external_user_id,external_chat_id,user_id,username,display_name,linked_at,last_seen_at)
SELECT 'telegram',telegram_user_id::text,telegram_user_id::text,user_id,telegram_username,NULL,
       COALESCE(linked_at,now()),COALESCE(last_seen_at,now())
FROM public.customer_telegram_accounts
ON CONFLICT (platform,external_user_id) DO NOTHING;
