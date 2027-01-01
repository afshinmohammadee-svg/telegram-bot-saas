-- Central management bots for Telegram, Bale and Rubika. Additive and idempotent.
CREATE TABLE IF NOT EXISTS public.customer_telegram_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  telegram_user_id bigint NOT NULL UNIQUE,
  telegram_username text,
  phone_number text,
  phone_verified_at timestamptz,
  linked_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_telegram_accounts_user ON public.customer_telegram_accounts(user_id);

CREATE TABLE IF NOT EXISTS public.telegram_link_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.telegram_link_challenges ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'telegram';
CREATE INDEX IF NOT EXISTS idx_telegram_link_challenges_expiry
  ON public.telegram_link_challenges(expires_at) WHERE consumed_at IS NULL;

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
  PRIMARY KEY (platform,external_user_id)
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

INSERT INTO public.management_channel_accounts
  (platform,external_user_id,external_chat_id,user_id,username,display_name,linked_at,last_seen_at)
SELECT 'telegram',telegram_user_id::text,telegram_user_id::text,user_id,telegram_username,NULL,
       COALESCE(linked_at,now()),COALESCE(last_seen_at,now())
FROM public.customer_telegram_accounts
ON CONFLICT (platform,external_user_id) DO NOTHING;
