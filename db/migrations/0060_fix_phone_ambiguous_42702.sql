-- Bale confirm still failed after 0059 with pg 42702
-- (column reference "phone" is ambiguous), then 25P01
-- (ROLLBACK TO SAVEPOINT can only be used in transaction blocks) in the
-- worker masked it. The 42702 half is here: 0059 declared a local variable
-- named `phone`, which collides with reservation_phone_blocks.phone in
-- `app_normalize_ir_mobile(b.phone) = phone` (and 0055's guard had the
-- identical `b.phone = phone`). PL/pgSQL cannot tell variable from column.
--
-- Fix: rename every local to a v_ prefix that matches no column
-- (v_phone, v_existing, v_used, v_ctx, v_target), keep all column
-- references table-qualified (b.phone, s.verified_phone, r.status, ...),
-- and qualify deposit-receipt input parameters by function name.
-- Semantics are unchanged from 0055/0059; only names/qualification change.
-- The 25P01 half is fixed in worker/index.ts (request-client wrapper no
-- longer treats ROLLBACK TO SAVEPOINT as a transaction end).


-- Booking guard (0055) had the same defect: local variable `phone` collided
-- with reservation_phone_blocks.phone in `b.phone = phone`, raising
-- 42702 (column reference "phone" is ambiguous) on every Bale/Rubika
-- confirm that reached the phone-block check.
CREATE OR REPLACE FUNCTION public.app_booking_guard(
  p_workspace_id uuid,
  p_phone text,
  p_monthly_limit int
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_ctx jsonb := public.app_current_context();
  v_phone text := NULLIF(btrim(COALESCE(p_phone,'')), '');
  v_used bigint;
BEGIN
  IF p_workspace_id IS NULL THEN
    RETURN 'forbidden';
  END IF;
  IF NOT (
    (
      v_ctx->>'management_platform' IS NOT NULL
      AND v_ctx->>'management_external_user_id' IS NOT NULL
      AND v_phone IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.public_bot_sessions s
        WHERE s.platform = v_ctx->>'management_platform'
          AND s.external_user_id = v_ctx->>'management_external_user_id'
          AND s.workspace_id = p_workspace_id
          AND s.verified_phone = v_phone
          AND s.phone_verified_at IS NOT NULL
      )
    )
    OR EXISTS (
      SELECT 1 FROM public.channel_accounts ca
      WHERE ca.workspace_id = p_workspace_id
        AND (
          (ca.id::text = v_ctx->>'channel_account_id'
            AND NULLIF(ca.webhook_secret_hash,'') = v_ctx->>'webhook_secret_hash')
          OR (ca.channel = 'instagram'
            AND ca.external_account_id = v_ctx->>'external_account_id')
        )
    )
    OR public.app_is_workspace_member(p_workspace_id)
    OR (
      v_phone IS NOT NULL
      AND v_ctx->>'storefront_phone' = v_phone
      AND public.app_can_public_storefront_workspace(p_workspace_id)
    )
  ) THEN
    RETURN 'forbidden';
  END IF;

  IF v_phone IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.reservation_phone_blocks b
    WHERE b.workspace_id = p_workspace_id
      AND b.phone = v_phone
      AND b.active = true
      AND (b.expires_at IS NULL OR b.expires_at > now())
  ) THEN
    RETURN 'phone_blocked';
  END IF;

  IF p_monthly_limit IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended(p_workspace_id::text || ':reservations_monthly', 0));
    SELECT count(*) INTO v_used
    FROM public.business_reservations r
    WHERE r.workspace_id = p_workspace_id
      AND r.created_at >= date_trunc('month', now())
      AND r.status <> 'cancelled';
    IF v_used >= p_monthly_limit THEN
      RETURN 'quota_exceeded';
    END IF;
  END IF;

  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.app_booking_guard(uuid,text,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_booking_guard(uuid,text,int) TO app_preview_runtime;

CREATE OR REPLACE FUNCTION public.app_create_public_bot_reservation(
  p_reservation_id uuid, p_workspace_id uuid, p_platform text,
  p_external_customer_id text, p_customer_name text, p_customer_phone text,
  p_service_id text, p_service_name text, p_starts_at timestamptz,
  p_ends_at timestamptz, p_notes text, p_resource_id text,
  p_resource_name text, p_resource_ids text[], p_buffer_before_minutes int,
  p_buffer_after_minutes int, p_confirmation_mode text,
  p_deposit_amount_minor bigint, p_deposit_status text,
  p_idempotency_key text, p_monthly_limit int
)
RETURNS TABLE(id uuid, status text, deposit_status text, created boolean, guard_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
  v_existing record;
  v_used bigint;
  v_phone text := public.app_normalize_ir_mobile(p_customer_phone);
BEGIN
  IF p_workspace_id IS NULL OR p_platform NOT IN ('telegram','bale','rubika')
     OR NULLIF(btrim(COALESCE(p_external_customer_id,'')),'') IS NULL
     OR v_phone IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.public_bot_sessions s
       WHERE s.platform = p_platform
         AND s.external_user_id = p_external_customer_id
         AND public.app_normalize_ir_mobile(s.verified_phone) = v_phone
         AND s.phone_verified_at IS NOT NULL
     ) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, false, 'forbidden'::text;
    RETURN;
  END IF;
  -- Heal session workspace/phone format for later RLS-scoped reads.
  UPDATE public.public_bot_sessions s
     SET workspace_id = p_workspace_id, verified_phone = v_phone
   WHERE s.platform = p_platform AND s.external_user_id = p_external_customer_id;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_workspace_id::text || ':booking-resources', 0));

  IF p_idempotency_key IS NOT NULL THEN
    SELECT r.id, r.status, r.deposit_status INTO v_existing
    FROM public.business_reservations r
    WHERE r.workspace_id = p_workspace_id AND r.idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND AND v_existing.status <> 'cancelled' THEN
      RETURN QUERY SELECT v_existing.id, v_existing.status, v_existing.deposit_status, false, 'ok'::text;
      RETURN;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.reservation_phone_blocks b
    WHERE b.workspace_id = p_workspace_id
      AND public.app_normalize_ir_mobile(b.phone) = v_phone
      AND b.active = true AND (b.expires_at IS NULL OR b.expires_at > now())
  ) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, false, 'phone_blocked'::text;
    RETURN;
  END IF;

  IF p_monthly_limit IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_workspace_id::text || ':reservations_monthly', 0));
    SELECT count(*) INTO v_used FROM public.business_reservations r
    WHERE r.workspace_id = p_workspace_id
      AND r.created_at >= date_trunc('month', now()) AND r.status <> 'cancelled';
    IF v_used >= p_monthly_limit THEN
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
    p_customer_name, v_phone, p_service_id, p_service_name,
    p_starts_at, p_ends_at, 'requested', COALESCE(p_notes,''),
    p_resource_id, p_resource_name, p_resource_ids,
    COALESCE(p_buffer_before_minutes,0), COALESCE(p_buffer_after_minutes,0),
    now(), p_confirmation_mode, p_deposit_amount_minor, p_deposit_status,
    'central_bot', p_idempotency_key)
  ON CONFLICT (workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL
  DO NOTHING;

  IF NOT FOUND AND p_idempotency_key IS NOT NULL THEN
    SELECT r.id, r.status, r.deposit_status INTO v_existing
    FROM public.business_reservations r
    WHERE r.workspace_id = p_workspace_id AND r.idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT v_existing.id, v_existing.status, v_existing.deposit_status, false, 'ok'::text;
      RETURN;
    END IF;
  END IF;

  RETURN QUERY SELECT p_reservation_id, 'requested'::text, p_deposit_status, true, 'ok'::text;
END;
$$;
REVOKE ALL ON FUNCTION public.app_create_public_bot_reservation(uuid,uuid,text,text,text,text,text,text,timestamptz,timestamptz,text,text,text,text[],int,int,text,bigint,text,text,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_create_public_bot_reservation(uuid,uuid,text,text,text,text,text,text,timestamptz,timestamptz,text,text,text,text[],int,int,text,bigint,text,text,int) TO app_preview_runtime;

-- Deposit receipt: verified-phone session alone (normalized phone, any
-- session workspace) proves the central-bot customer; dedicated-bot branch
-- unchanged.
CREATE OR REPLACE FUNCTION public.app_submit_deposit_receipt(
  target_workspace_id uuid, target_channel text,
  target_external_customer_id text, target_conversation_id uuid,
  target_reservation_id uuid, reference text,
  receipt_file_id text, receipt_message_id text
)
RETURNS TABLE(id uuid, service_name text, customer_name text, already_submitted boolean, duplicate boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
  v_ctx jsonb := public.app_current_context();
  v_target public.business_reservations%ROWTYPE;
BEGIN
  SELECT r.* INTO v_target
  FROM public.business_reservations r
  WHERE r.workspace_id = target_workspace_id
    AND r.channel = target_channel
    AND r.external_customer_id = target_external_customer_id
    AND r.status = 'requested'
    AND r.deposit_status IN ('pending','rejected','submitted')
    AND (target_reservation_id IS NULL OR r.id = target_reservation_id)
    AND (
      EXISTS (
        SELECT 1 FROM public.public_bot_sessions s
        WHERE s.platform = r.channel
          AND s.external_user_id = r.external_customer_id
          AND public.app_normalize_ir_mobile(s.verified_phone)
              = public.app_normalize_ir_mobile(r.customer_phone)
          AND s.phone_verified_at IS NOT NULL
      )
      OR (
        target_conversation_id IS NOT NULL
        AND r.conversation_id = target_conversation_id
        AND EXISTS (
          SELECT 1 FROM public.channel_accounts ca
          WHERE ca.id::text = v_ctx->>'channel_account_id'
            AND ca.workspace_id = r.workspace_id
            AND ca.channel = r.channel
            AND NULLIF(ca.webhook_secret_hash,'') = v_ctx->>'webhook_secret_hash'
        )
      )
    )
  ORDER BY r.starts_at DESC
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  already_submitted := v_target.deposit_status = 'submitted';
  duplicate := already_submitted AND NULLIF(app_submit_deposit_receipt.reference,'') IS NOT NULL
    AND app_submit_deposit_receipt.reference = v_target.deposit_reference AND app_submit_deposit_receipt.receipt_file_id IS NULL;
  IF duplicate THEN
    id := v_target.id; service_name := v_target.service_name; customer_name := v_target.customer_name;
    RETURN NEXT; RETURN;
  END IF;
  UPDATE public.business_reservations r SET
    deposit_reference = COALESCE(NULLIF(app_submit_deposit_receipt.reference,''), r.deposit_reference),
    deposit_receipt_file_id = COALESCE(app_submit_deposit_receipt.receipt_file_id, r.deposit_receipt_file_id),
    deposit_receipt_message_id = COALESCE(app_submit_deposit_receipt.receipt_message_id, r.deposit_receipt_message_id),
    deposit_receipt_channel = target_channel,
    deposit_status = 'submitted',
    deposit_submitted_at = COALESCE(r.deposit_submitted_at, now()),
    deposit_reviewed_at = NULL, deposit_reviewed_by = NULL,
    deposit_review_note = NULL, updated_at = now()
  WHERE r.id = v_target.id;
  id := v_target.id; service_name := v_target.service_name; customer_name := v_target.customer_name;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.app_submit_deposit_receipt(uuid,text,text,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_submit_deposit_receipt(uuid,text,text,uuid,uuid,text,text,text) TO app_preview_runtime;
