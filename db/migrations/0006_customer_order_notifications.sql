ALTER TABLE public.business_orders
  ADD COLUMN IF NOT EXISTS conversation_id uuid NULL
  REFERENCES public.channel_conversations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS business_orders_conversation_idx
  ON public.business_orders(conversation_id, created_at DESC)
  WHERE conversation_id IS NOT NULL;
