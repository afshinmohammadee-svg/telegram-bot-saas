-- Optional reservation deposits, verified review history, and workspace phone blocks.
ALTER TABLE public.business_reservations
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.public_storefront_customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confirmation_mode text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS deposit_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS deposit_status text NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS deposit_reference text,
  ADD COLUMN IF NOT EXISTS deposit_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deposit_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS deposit_reviewed_by text REFERENCES public."user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deposit_review_note text,
  ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz;

ALTER TABLE public.business_reservations
  DROP CONSTRAINT IF EXISTS business_reservations_confirmation_mode_check,
  ADD CONSTRAINT business_reservations_confirmation_mode_check
    CHECK (confirmation_mode IN ('manual','phone','deposit')),
  DROP CONSTRAINT IF EXISTS business_reservations_deposit_status_check,
  ADD CONSTRAINT business_reservations_deposit_status_check
    CHECK (deposit_status IN ('not_required','pending','submitted','approved','rejected')),
  DROP CONSTRAINT IF EXISTS business_reservations_deposit_amount_check,
  ADD CONSTRAINT business_reservations_deposit_amount_check
    CHECK (deposit_amount_minor IS NULL OR deposit_amount_minor >= 0);

CREATE INDEX IF NOT EXISTS business_reservations_customer_idx
  ON public.business_reservations(workspace_id,customer_id,created_at DESC);
CREATE INDEX IF NOT EXISTS business_reservations_deposit_review_idx
  ON public.business_reservations(workspace_id,deposit_status,starts_at)
  WHERE deposit_status IN ('pending','submitted','rejected');

-- Customers may submit a payment reference only for their own verified reservation.
DROP POLICY IF EXISTS business_reservations_customer_deposit_update ON public.business_reservations;
CREATE POLICY business_reservations_customer_deposit_update ON public.business_reservations
  FOR UPDATE
  USING (
    channel='web'
    AND customer_id IS NOT NULL
    AND app_can_access_customer(customer_id)
    AND deposit_status IN ('pending','rejected')
  )
  WITH CHECK (
    channel='web'
    AND customer_id IS NOT NULL
    AND app_can_access_customer(customer_id)
    AND deposit_status='submitted'
  );

CREATE TABLE IF NOT EXISTS public.reservation_phone_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  phone text NOT NULL,
  reason text NOT NULL DEFAULT '',
  created_by text REFERENCES public."user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  CHECK (phone ~ '^[0-9]{10,15}$'),
  CHECK (expires_at IS NULL OR expires_at > created_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS reservation_phone_blocks_active_unique
  ON public.reservation_phone_blocks(workspace_id,phone) WHERE active=true;
CREATE INDEX IF NOT EXISTS reservation_phone_blocks_lookup
  ON public.reservation_phone_blocks(workspace_id,phone,active);

ALTER TABLE public.reservation_phone_blocks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reservation_phone_blocks_read ON public.reservation_phone_blocks;
CREATE POLICY reservation_phone_blocks_read ON public.reservation_phone_blocks
  FOR SELECT USING (
    app_has_workspace_permission(workspace_id,'reservations.manage')
    OR (app_can_public_storefront_workspace(workspace_id)
      AND phone=(app_current_context()->>'storefront_phone'))
  );
DROP POLICY IF EXISTS reservation_phone_blocks_insert ON public.reservation_phone_blocks;
CREATE POLICY reservation_phone_blocks_insert ON public.reservation_phone_blocks
  FOR INSERT WITH CHECK (
    app_has_workspace_permission(workspace_id,'reservations.manage')
    AND created_by=(app_current_context()->>'user_id')
  );
DROP POLICY IF EXISTS reservation_phone_blocks_update ON public.reservation_phone_blocks;
CREATE POLICY reservation_phone_blocks_update ON public.reservation_phone_blocks
  FOR UPDATE USING (app_has_workspace_permission(workspace_id,'reservations.manage'))
  WITH CHECK (app_has_workspace_permission(workspace_id,'reservations.manage'));
DROP POLICY IF EXISTS reservation_phone_blocks_delete ON public.reservation_phone_blocks;
CREATE POLICY reservation_phone_blocks_delete ON public.reservation_phone_blocks
  FOR DELETE USING (app_has_workspace_permission(workspace_id,'reservations.manage'));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.reservation_phone_blocks TO app_preview_runtime;

CREATE TABLE IF NOT EXISTS public.business_reservation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL REFERENCES public.business_reservations(id) ON DELETE CASCADE,
  actor_user_id text REFERENCES public."user"(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS business_reservation_events_history
  ON public.business_reservation_events(workspace_id,reservation_id,created_at DESC);
ALTER TABLE public.business_reservation_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS business_reservation_events_read ON public.business_reservation_events;
CREATE POLICY business_reservation_events_read ON public.business_reservation_events
  FOR SELECT USING (app_has_workspace_permission(workspace_id,'reservations.read'));
DROP POLICY IF EXISTS business_reservation_events_insert ON public.business_reservation_events;
CREATE POLICY business_reservation_events_insert ON public.business_reservation_events
  FOR INSERT WITH CHECK (
    app_has_workspace_permission(workspace_id,'reservations.manage')
    OR (
      app_can_public_storefront_workspace(workspace_id)
      AND event_type IN ('created','deposit_submitted')
      AND EXISTS (
        SELECT 1 FROM public.business_reservations r
        WHERE r.id=reservation_id AND r.workspace_id=business_reservation_events.workspace_id
          AND app_can_access_customer(r.customer_id)
      )
    )
  );

-- Bind a public reservation to the customer whose verified session is active.
ALTER POLICY business_reservations_insert ON public.business_reservations
  WITH CHECK (
    app_can_operate_workspace(workspace_id)
    OR (
      conversation_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.channel_conversations cc
        WHERE cc.id=business_reservations.conversation_id
          AND cc.workspace_id=business_reservations.workspace_id
          AND app_can_operate_conversation(cc.id)
      )
    )
    OR (
      channel='web'
      AND app_can_public_storefront_workspace(workspace_id)
      AND (customer_id IS NULL OR app_can_access_customer(customer_id))
      AND (
        app_can_submit_storefront_request(workspace_id,NULL::uuid,conversation_id)
        OR EXISTS (
          SELECT 1 FROM public.public_storefront_customers c
          WHERE c.workspace_id=business_reservations.workspace_id
            AND c.phone=business_reservations.customer_phone
            AND app_can_access_customer(c.id)
        )
      )
    )
  );
GRANT SELECT,INSERT ON public.business_reservation_events TO app_preview_runtime;
