-- Reservation source + deposit receipt screenshot reference.
ALTER TABLE public.business_reservations
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS deposit_receipt_file_id text,
  ADD COLUMN IF NOT EXISTS deposit_receipt_message_id text,
  ADD COLUMN IF NOT EXISTS deposit_receipt_channel text,
  ADD COLUMN IF NOT EXISTS deposit_receipt_image text;
UPDATE public.business_reservations SET source=CASE
  WHEN conversation_id IS NOT NULL OR channel_account_id IS NOT NULL THEN 'dedicated_bot'
  WHEN channel IN ('telegram','bale','rubika') AND external_customer_id IS NOT NULL THEN 'central_bot'
  WHEN channel='web' AND notes LIKE 'ثبت توسط مدیر%' THEN 'panel'
  ELSE 'public_page' END
WHERE source IS NULL;
