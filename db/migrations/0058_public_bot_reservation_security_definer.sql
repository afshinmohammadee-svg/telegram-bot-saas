-- Bale/Rubika central-bot booking failed with the generic system error at
-- confirm («بله») even though the session, verified phone and flow state
-- were stored: the reservation INSERT (and app_booking_guard) depend on
-- RLS policies whose EXISTS subqueries read public_bot_sessions under the
-- request-context policies (management platform + webhook-secret hash).
-- When that context is not reliably present on the pooled connection
-- transaction, the guard returns 'forbidden' / the insert raises 42501 --
-- the same failure class fixed for owner provisioning in 0057.
--
-- This SECURITY DEFINER helper validates the caller itself instead: a
-- public_bot_sessions row must exist for (platform, external user,
-- workspace) with the verified phone equal to the booking phone. It also
-- re-checks the phone block and monthly quota and honours the idempotency
-- key, returning a status instead of raising for expected outcomes:
--   guard_status: 'ok' | 'forbidden' | 'phone_blocked' | 'quota_exceeded'
--   created=false when the idempotency key already had a reservation.
CREATE OR REPLACE FUNCTION public.app_create_public_bot_reservation(
  p_reservation_id uuid,
  p_workspace_id uuid,
  p_platform text,
  p_external_customer_id text,
  p_customer_name text,
  p_customer_phone text,
  p_service_id text,
  p_service_name text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_notes text,
  p_resource_id text,
  p_resource_name text,
  p_resource_ids text[],
  p_buffer_before_minutes int,
  p_buffer_after_minutes int,
  p_confirmation_mode text,
  p_deposit_amount_minor bigint,
  p_deposit_status text,
  p_idempotency_key text,
  p_monthly_limit int
)
RETURNS TABLE(id uuid, status text, deposit_status text, created boolean, guard_status text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  existing record;
  used bigint;
BEGIN
  IF p_workspace_id IS NULL OR p_platform NOT IN ('telegram','bale','rubika')
     OR NULLIF(btrim(COALESCE(p_external_customer_id,'')),'') IS NULL
     OR NULLIF(btrim(COALESCE(p_customer_phone,'')),'') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.public_bot_sessions s
       WHERE s.platform = p_platform
         AND s.external_user_id = p_external_customer_id
         AND s.workspace_id = p_workspace_id
         AND s.verified_phone = p_customer_phone
         AND s.phone_verified_at IS NOT NULL
     ) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, false, 'forbidden'::text;
    RETURN;
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_workspace_id::text || ':booking-resources', 0));

  IF p_idempotency_key IS NOT NULL THEN
    SELECT r.id, r.status, r.deposit_status INTO existing
    FROM public.business_reservations r
    WHERE r.workspace_id = p_workspace_id
      AND r.idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND AND existing.status <> 'cancelled' THEN
      RETURN QUERY SELECT existing.id, existing.status, existing.deposit_status, false, 'ok'::text;
      RETURN;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.reservation_phone_blocks b
    WHERE b.workspace_id = p_workspace_id
      AND b.phone = p_customer_phone
      AND b.active = true
      AND (b.expires_at IS NULL OR b.expires_at > now())
  ) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, false, 'phone_blocked'::text;
    RETURN;
  END IF;

  IF p_monthly_limit IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended(p_workspace_id::text || ':reservations_monthly', 0));
    SELECT count(*) INTO used
    FROM public.business_reservations r
    WHERE r.workspace_id = p_workspace_id
      AND r.created_at >= date_trunc('month', now())
      AND r.status <> 'cancelled';
    IF used >= p_monthly_limit THEN
      RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, false, 'quota_exceeded'::text;
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.business_reservations(
    id, workspace_id, channel, external_customer_id, customer_name,
    customer_phone, service_id, service_name, starts_at, ends_at, status,
    notes, resource_id, resource_name, resource_ids,
    buffer_before_minutes, buffer_after_minutes, phone_verified_at,
    confirmation_mode, deposit_amount_minor, deposit_status, source,
    idempotency_key)
  VALUES (
    p_reservation_id, p_workspace_id, p_platform, p_external_customer_id,
    p_customer_name, p_customer_phone, p_service_id, p_service_name,
    p_starts_at, p_ends_at, 'requested', COALESCE(p_notes,''),
    p_resource_id, p_resource_name, p_resource_ids,
    COALESCE(p_buffer_before_minutes,0), COALESCE(p_buffer_after_minutes,0),
    now(), p_confirmation_mode, p_deposit_amount_minor, p_deposit_status,
    'central_bot', p_idempotency_key)
  ON CONFLICT (workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL
  DO NOTHING;

  IF NOT FOUND AND p_idempotency_key IS NOT NULL THEN
    SELECT r.id, r.status, r.deposit_status INTO existing
    FROM public.business_reservations r
    WHERE r.workspace_id = p_workspace_id
      AND r.idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT existing.id, existing.status, existing.deposit_status, false, 'ok'::text;
      RETURN;
    END IF;
  END IF;

  RETURN QUERY SELECT p_reservation_id, 'requested'::text, p_deposit_status, true, 'ok'::text;
END;
$$;
REVOKE ALL ON FUNCTION public.app_create_public_bot_reservation(uuid,uuid,text,text,text,text,text,text,timestamptz,timestamptz,text,text,text,text[],int,int,text,bigint,text,text,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_create_public_bot_reservation(uuid,uuid,text,text,text,text,text,text,timestamptz,timestamptz,text,text,text,text[],int,int,text,bigint,text,text,int) TO app_preview_runtime;
