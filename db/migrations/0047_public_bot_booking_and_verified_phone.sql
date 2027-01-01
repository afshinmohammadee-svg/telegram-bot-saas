-- In-bot reservation + verified phone for the central public bot.
-- Customers complete booking inside Telegram/Bale/Rubika chat; the public
-- storefront page is no longer required. Flow state and the verified phone
-- (shared via request_contact / AskMyPhoneNumber, owner-checked in worker)
-- live on the public bot session.
ALTER TABLE public.public_bot_sessions
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS verified_phone text,
  ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz;

-- Allow a public-bot customer with a verified phone to insert their own
-- reservation (channel + external id must match their session, and the
-- reservation phone must be the verified one).
DROP POLICY IF EXISTS business_reservations_public_bot_insert ON public.business_reservations;
CREATE POLICY business_reservations_public_bot_insert ON public.business_reservations
  FOR INSERT WITH CHECK (
    status = 'requested'
    AND phone_verified_at IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.public_bot_sessions s
      WHERE s.platform = business_reservations.channel
        AND s.external_user_id = business_reservations.external_customer_id
        AND s.workspace_id = business_reservations.workspace_id
        AND s.verified_phone IS NOT NULL
        AND s.verified_phone = business_reservations.customer_phone
        AND s.phone_verified_at IS NOT NULL
    )
  );

-- Allow the same customer to submit their deposit reference afterwards.
DROP POLICY IF EXISTS business_reservations_public_bot_deposit_update ON public.business_reservations;
CREATE POLICY business_reservations_public_bot_deposit_update ON public.business_reservations
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM public.public_bot_sessions s
      WHERE s.platform = business_reservations.channel
        AND s.external_user_id = business_reservations.external_customer_id
        AND s.workspace_id = business_reservations.workspace_id
        AND s.verified_phone = business_reservations.customer_phone
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.public_bot_sessions s
      WHERE s.platform = business_reservations.channel
        AND s.external_user_id = business_reservations.external_customer_id
        AND s.workspace_id = business_reservations.workspace_id
        AND s.verified_phone = business_reservations.customer_phone
    )
  );
