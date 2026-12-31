-- Bale booking still failed at confirm after 0058 (early tracking code was
-- accepted, then «بله» -> system error). The 0058 definer validation was
-- stricter than the worker's own session handling: it required the session
-- row's workspace_id to already equal the booking workspace and the stored
-- verified_phone to byte-match the normalized booking phone. A session
-- created under another business link, or a phone stored in international
-- format by a messenger contact share, made the definer return 'forbidden'
-- even though the worker had a verified phone for this sender.
--
-- Relax both definer helpers: a public_bot_sessions row for
-- (platform, external user) whose verified phone normalizes to the booking
-- phone is sufficient proof (the worker only reaches here from the
-- webhook-authenticated central bot for that workspace slug); heal the
-- session's workspace_id/phone format in passing. Same for the deposit
-- receipt helper: drop the management-context requirement when the
-- verified-phone session matches the reservation.
CREATE OR REPLACE FUNCTION public.app_normalize_ir_mobile(p_phone text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public AS $$
  SELECT CASE
    WHEN d ~ '^0098[0-9]{10}$' THEN '0' || substr(d, 5)
    WHEN d ~ '^98[0-9]{10}$' THEN '0' || substr(d, 3)
    WHEN d ~ '^09[0-9]{9}$' THEN d
    ELSE NULL END
  FROM (SELECT regexp_replace(COALESCE(p_phone,''), '[^0-9]', '', 'g') AS d) x;
$$;
REVOKE ALL ON FUNCTION public.app_normalize_ir_mobile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_normalize_ir_mobile(text) TO app_preview_runtime;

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
  existing record;
  used bigint;
  phone text := public.app_normalize_ir_mobile(p_customer_phone);
BEGIN
  IF p_workspace_id IS NULL OR p_platform NOT IN ('telegram','bale','rubika')
     OR NULLIF(btrim(COALESCE(p_external_customer_id,'')),'') IS NULL
     OR phone IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.public_bot_sessions s
       WHERE s.platform = p_platform
         AND s.external_user_id = p_external_customer_id
         AND public.app_normalize_ir_mobile(s.verified_phone) = phone
         AND s.phone_verified_at IS NOT NULL
     ) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, false, 'forbidden'::text;
    RETURN;
  END IF;
  -- Heal session workspace/phone format for later RLS-scoped reads.
  UPDATE public.public_bot_sessions
     SET workspace_id = p_workspace_id, verified_phone = phone
   WHERE platform = p_platform AND external_user_id = p_external_customer_id;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_workspace_id::text || ':booking-resources', 0));

  IF p_idempotency_key IS NOT NULL THEN
    SELECT r.id, r.status, r.deposit_status INTO existing
    FROM public.business_reservations r
    WHERE r.workspace_id = p_workspace_id AND r.idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND AND existing.status <> 'cancelled' THEN
      RETURN QUERY SELECT existing.id, existing.status, existing.deposit_status, false, 'ok'::text;
      RETURN;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.reservation_phone_blocks b
    WHERE b.workspace_id = p_workspace_id
      AND public.app_normalize_ir_mobile(b.phone) = phone
      AND b.active = true AND (b.expires_at IS NULL OR b.expires_at > now())
  ) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, false, 'phone_blocked'::text;
    RETURN;
  END IF;

  IF p_monthly_limit IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_workspace_id::text || ':reservations_monthly', 0));
    SELECT count(*) INTO used FROM public.business_reservations r
    WHERE r.workspace_id = p_workspace_id
      AND r.created_at >= date_trunc('month', now()) AND r.status <> 'cancelled';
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
    p_customer_name, phone, p_service_id, p_service_name,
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
    WHERE r.workspace_id = p_workspace_id AND r.idempotency_key = p_idempotency_key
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
  ctx jsonb := public.app_current_context();
  target public.business_reservations%ROWTYPE;
BEGIN
  SELECT r.* INTO target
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
          WHERE ca.id::text = ctx->>'channel_account_id'
            AND ca.workspace_id = r.workspace_id
            AND ca.channel = r.channel
            AND NULLIF(ca.webhook_secret_hash,'') = ctx->>'webhook_secret_hash'
        )
      )
    )
  ORDER BY r.starts_at DESC
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  already_submitted := target.deposit_status = 'submitted';
  duplicate := already_submitted AND NULLIF(reference,'') IS NOT NULL
    AND reference = target.deposit_reference AND receipt_file_id IS NULL;
  IF duplicate THEN
    id := target.id; service_name := target.service_name; customer_name := target.customer_name;
    RETURN NEXT; RETURN;
  END IF;
  UPDATE public.business_reservations r SET
    deposit_reference = COALESCE(NULLIF(reference,''), r.deposit_reference),
    deposit_receipt_file_id = COALESCE(receipt_file_id, r.deposit_receipt_file_id),
    deposit_receipt_message_id = COALESCE(receipt_message_id, r.deposit_receipt_message_id),
    deposit_receipt_channel = target_channel,
    deposit_status = 'submitted',
    deposit_submitted_at = COALESCE(r.deposit_submitted_at, now()),
    deposit_reviewed_at = NULL, deposit_reviewed_by = NULL,
    deposit_review_note = NULL, updated_at = now()
  WHERE r.id = target.id;
  id := target.id; service_name := target.service_name; customer_name := target.customer_name;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.app_submit_deposit_receipt(uuid,text,text,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_submit_deposit_receipt(uuid,text,text,uuid,uuid,text,text,text) TO app_preview_runtime;
