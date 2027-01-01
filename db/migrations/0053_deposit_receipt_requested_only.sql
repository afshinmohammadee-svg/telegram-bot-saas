-- Reliability: deposit receipt only for requested reservations; same-reference
-- resend is a duplicate (no overwrite, caller skips owner re-notification).
DROP FUNCTION IF EXISTS public.app_submit_deposit_receipt(uuid,text,text,uuid,uuid,text,text,text);
-- The direct UPDATE in the worker could match 0 rows under RLS (UPDATE only
-- touches SELECT-visible rows) and the status stayed 'pending'
-- (در انتظار پرداخت بیعانه) even though the customer sent the code.
-- This SECURITY DEFINER function validates ownership itself:
--   central bot: management context matches channel+sender and the public
--     bot session verified phone equals the reservation phone;
--   dedicated bot: reservation conversation matches and the channel webhook
--     context (channel_account_id + webhook secret hash) owns the workspace.
-- It transitions pending/rejected -> submitted (در انتظار بررسی بیعانه);
-- re-sending while submitted updates the reference (idempotent).
CREATE OR REPLACE FUNCTION public.app_submit_deposit_receipt(
  target_workspace_id uuid,
  target_channel text,
  target_external_customer_id text,
  target_conversation_id uuid,
  target_reservation_id uuid,
  reference text,
  receipt_file_id text,
  receipt_message_id text
)
RETURNS TABLE(id uuid, service_name text, customer_name text, already_submitted boolean, duplicate boolean)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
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
      -- central public bot: verified-phone session for this sender
      (
        ctx->>'management_platform' = target_channel
        AND ctx->>'management_external_user_id' = target_external_customer_id
        AND EXISTS (
          SELECT 1 FROM public.public_bot_sessions s
          WHERE s.platform = r.channel
            AND s.external_user_id = r.external_customer_id
            AND s.workspace_id = r.workspace_id
            AND s.verified_phone IS NOT NULL
            AND s.verified_phone = r.customer_phone
            AND s.phone_verified_at IS NOT NULL
        )
      )
      OR
      -- dedicated bot: own conversation + channel webhook context
      (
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
  IF NOT FOUND THEN
    RETURN;
  END IF;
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
    deposit_reviewed_at = NULL,
    deposit_reviewed_by = NULL,
    deposit_review_note = NULL,
    updated_at = now()
  WHERE r.id = target.id;
  id := target.id;
  service_name := target.service_name;
  customer_name := target.customer_name;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.app_submit_deposit_receipt(uuid,text,text,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_submit_deposit_receipt(uuid,text,text,uuid,uuid,text,text,text) TO app_preview_runtime;
