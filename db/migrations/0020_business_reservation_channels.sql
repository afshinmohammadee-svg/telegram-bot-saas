ALTER TABLE public.business_reservations
  DROP CONSTRAINT IF EXISTS business_reservations_channel_check;

ALTER TABLE public.business_reservations
  ADD CONSTRAINT business_reservations_channel_check
  CHECK (channel IN ('telegram','instagram','web','bale','rubika'));
