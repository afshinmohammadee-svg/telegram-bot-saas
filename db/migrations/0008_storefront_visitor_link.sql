ALTER TABLE public.public_storefront_requests
  ADD COLUMN IF NOT EXISTS conversation_id uuid NULL REFERENCES public.channel_conversations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS channel_account_id uuid NULL REFERENCES public.channel_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS external_customer_id text NULL,
  ADD COLUMN IF NOT EXISTS channel text NULL;
CREATE INDEX IF NOT EXISTS public_storefront_requests_conversation_idx
  ON public.public_storefront_requests(conversation_id)
  WHERE conversation_id IS NOT NULL;