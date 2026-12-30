-- Root cause of "ثبت رزرو انجام نشد" in the central public bot:
-- migration 0047 added INSERT/UPDATE policies for public-bot customers but
-- no SELECT policy. PostgreSQL requires the new row to satisfy a SELECT
-- policy for INSERT ... RETURNING, and UPDATE only touches rows visible
-- under a SELECT policy, so the booking insert raised 42501 (RLS) and the
-- deposit-reference update matched zero rows.
-- The worker now generates the reservation id client-side and inserts
-- without RETURNING, and this policy lets the same verified public-bot
-- customer read (and therefore update the deposit reference of) only their
-- own reservations. Dedicated-bot customers get the equivalent read access
-- scoped to their own conversation.
DROP POLICY IF EXISTS business_reservations_public_bot_read ON public.business_reservations;
CREATE POLICY business_reservations_public_bot_read ON public.business_reservations
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.public_bot_sessions s
      WHERE s.platform = business_reservations.channel
        AND s.external_user_id = business_reservations.external_customer_id
        AND s.workspace_id = business_reservations.workspace_id
        AND s.verified_phone IS NOT NULL
        AND s.verified_phone = business_reservations.customer_phone
        AND s.phone_verified_at IS NOT NULL
    )
    OR (
      conversation_id IS NOT NULL
      AND conversation_id::text = (public.app_current_context()->>'conversation_id')
    )
  );
