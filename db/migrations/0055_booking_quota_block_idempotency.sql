-- Reliability: one guard for every booking insert path (central public bot,
-- dedicated bot, panel, public page): monthly plan quota + workspace phone
-- block, checked inside the caller's transaction; plus idempotency keys so a
-- retried confirm cannot create a second reservation for the same slot.
--
-- Why a SECURITY DEFINER function: reservation_phone_blocks is only readable
-- by reservations.manage or the storefront-phone context (0032), and a bot
-- customer context cannot count the workspace's reservations under RLS.
-- The function validates the caller context itself (same patterns as
-- app_submit_deposit_receipt in 0053 / app_can_access_workspace_private in
-- 0011) and returns a status instead of raising, so callers can show a
-- Persian message without aborting their transaction:
--   'ok' | 'phone_blocked' | 'quota_exceeded' | 'forbidden'
-- p_monthly_limit is the plan entitlement 'reservations_monthly' resolved by
-- the caller (worker workspaceEntitlements/configuredEntitlementLimit);
-- NULL means unlimited. Quota semantics match monthlyReservationQuotaAvailable
-- in worker/index.ts: rows created in the current calendar month with
-- status <> 'cancelled'. Call inside the insert transaction: the advisory
-- xact lock (same key as the worker helper) serializes check + insert.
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
  ctx jsonb := public.app_current_context();
  phone text := NULLIF(btrim(COALESCE(p_phone,'')), '');
  used bigint;
BEGIN
  IF p_workspace_id IS NULL THEN
    RETURN 'forbidden';
  END IF;
  IF NOT (
    -- central public bot: management platform+sender with a verified-phone
    -- session for this workspace, and the booking phone is that verified one
    (
      ctx->>'management_platform' IS NOT NULL
      AND ctx->>'management_external_user_id' IS NOT NULL
      AND phone IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.public_bot_sessions s
        WHERE s.platform = ctx->>'management_platform'
          AND s.external_user_id = ctx->>'management_external_user_id'
          AND s.workspace_id = p_workspace_id
          AND s.verified_phone = phone
          AND s.phone_verified_at IS NOT NULL
      )
    )
    OR
    -- dedicated bot: channel webhook context owns this workspace
    -- (mirrors app_can_access_workspace_private, incl. Instagram external id)
    EXISTS (
      SELECT 1 FROM public.channel_accounts ca
      WHERE ca.workspace_id = p_workspace_id
        AND (
          (ca.id::text = ctx->>'channel_account_id'
            AND NULLIF(ca.webhook_secret_hash,'') = ctx->>'webhook_secret_hash')
          OR (ca.channel = 'instagram'
            AND ca.external_account_id = ctx->>'external_account_id')
        )
    )
    OR
    -- panel: workspace owner/member via app.user_id (incl. super admin)
    public.app_is_workspace_member(p_workspace_id)
    OR
    -- public storefront page: slug context with the verified storefront phone
    (
      phone IS NOT NULL
      AND ctx->>'storefront_phone' = phone
      AND public.app_can_public_storefront_workspace(p_workspace_id)
    )
  ) THEN
    RETURN 'forbidden';
  END IF;

  IF phone IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.reservation_phone_blocks b
    WHERE b.workspace_id = p_workspace_id
      AND b.phone = phone
      AND b.active = true
      AND (b.expires_at IS NULL OR b.expires_at > now())
  ) THEN
    RETURN 'phone_blocked';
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
      RETURN 'quota_exceeded';
    END IF;
  END IF;

  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.app_booking_guard(uuid,text,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_booking_guard(uuid,text,int) TO app_preview_runtime;

-- Idempotency: deterministic key per (workspace, sender, service, slot,
-- phone) from worker/bot-booking.ts bookingIdempotencyKey(). NULL for paths
-- that do not set one yet (panel/public/dedicated until wired in index.ts).
ALTER TABLE public.business_reservations
  ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE UNIQUE INDEX IF NOT EXISTS business_reservations_idempotency_unique
  ON public.business_reservations(workspace_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Bot-connect guard: channel_accounts only has
-- UNIQUE(workspace_id, channel, external_account_id), so the same bot could be
-- connected active in two workspaces and webhooks would fight. A unique
-- partial index on (channel, external_account_id) WHERE status='active' is
-- the real fix, but creating it here would fail the whole migration if
-- duplicate active rows already exist in production. Deferred until checked:
--   SELECT channel, external_account_id, count(*) FROM public.channel_accounts
--   WHERE status='active' GROUP BY 1,2 HAVING count(*) > 1;
-- then CREATE UNIQUE INDEX channel_accounts_active_external_unique
--   ON public.channel_accounts(channel, external_account_id)
--   WHERE status='active';
-- Until then, connect paths in worker/index.ts must call this lookup before
-- inserting/activating and reject when another workspace owns the account.
-- Caller must be a signed-in workspace owner/member (app.user_id) or the
-- channel webhook context for that account; returns NULL otherwise / when no
-- active owner exists. Note: a merely 'pending' row in another workspace is
-- not reported, so two simultaneous connects can still race until the index.
CREATE OR REPLACE FUNCTION public.app_channel_account_owner(
  p_channel text,
  p_external_account_id text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  ctx jsonb := public.app_current_context();
  owner_workspace_id uuid;
BEGIN
  IF NULLIF(btrim(COALESCE(p_channel,'')),'') IS NULL
     OR NULLIF(btrim(COALESCE(p_external_account_id,'')),'') IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT (
    public.app_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.workspaces w
      WHERE w.owner_user_id = ctx->>'user_id'
    )
    OR EXISTS (
      SELECT 1 FROM public.workspace_members m
      WHERE m.user_id = ctx->>'user_id'
    )
    OR EXISTS (
      SELECT 1 FROM public.channel_accounts ca
      WHERE ca.channel = p_channel
        AND ca.external_account_id = p_external_account_id
        AND ca.id::text = ctx->>'channel_account_id'
        AND NULLIF(ca.webhook_secret_hash,'') = ctx->>'webhook_secret_hash'
    )
  ) THEN
    RETURN NULL;
  END IF;
  SELECT ca.workspace_id INTO owner_workspace_id
  FROM public.channel_accounts ca
  WHERE ca.channel = p_channel
    AND ca.external_account_id = p_external_account_id
    AND ca.status = 'active'
  ORDER BY ca.created_at ASC
  LIMIT 1;
  RETURN owner_workspace_id;
END;
$$;
REVOKE ALL ON FUNCTION public.app_channel_account_owner(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_channel_account_owner(text,text) TO app_preview_runtime;
