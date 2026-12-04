ALTER TABLE public.channel_accounts DROP CONSTRAINT IF EXISTS channel_accounts_channel_check;
ALTER TABLE public.channel_accounts ADD CONSTRAINT channel_accounts_channel_check CHECK (channel = ANY (ARRAY['telegram'::text, 'instagram'::text, 'bale'::text, 'rubika'::text]));
