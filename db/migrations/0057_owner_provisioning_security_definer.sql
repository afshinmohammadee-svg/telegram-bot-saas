-- 0057: fresh-account provisioning must not depend on the request RLS
-- session context (app.user_id). Live symptom after 0056: new signup had
-- workspace=null, /api/overview and /api/bots returned 42501 row-level
-- security errors, and bootstrap failed, because every provisioning INSERT
-- (workspaces, workspace_members, trial_claims, workspace_subscriptions)
-- is gated by policies reading app_current_context()->>'user_id'.
-- These SECURITY DEFINER helpers verify ownership themselves and run as
-- the table owner, so provisioning/healing works even if the pooled
-- connection loses the transaction-local context. Idempotent.

CREATE OR REPLACE FUNCTION public.app_ensure_owner_membership(p_workspace_id uuid, p_user_id text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id AND w.owner_user_id = p_user_id) THEN
    RAISE EXCEPTION 'workspace owner mismatch' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.workspace_members(workspace_id, user_id, role, permissions, invited_by)
  VALUES (p_workspace_id, p_user_id, 'owner', '{}'::jsonb, p_user_id)
  ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'owner'
  WHERE public.workspace_members.role <> 'owner';
END $$;

CREATE OR REPLACE FUNCTION public.app_ensure_owned_workspace(p_user_id text, p_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."user" u WHERE u.id = p_user_id) THEN
    RAISE EXCEPTION 'user not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT w.id INTO v_id FROM public.workspaces w
  WHERE w.owner_user_id = p_user_id ORDER BY w.created_at LIMIT 1;
  IF v_id IS NULL THEN
    INSERT INTO public.workspaces(owner_user_id, name, slug)
    VALUES (p_user_id, left(coalesce(nullif(p_name, ''), 'فضای کاری'), 160),
            'ws-' || substr(md5(p_user_id), 1, 20))
    ON CONFLICT (slug) DO NOTHING
    RETURNING id INTO v_id;
  END IF;
  IF v_id IS NULL THEN
    SELECT w.id INTO v_id FROM public.workspaces w
    WHERE w.owner_user_id = p_user_id ORDER BY w.created_at LIMIT 1;
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.workspaces(owner_user_id, name, slug)
    VALUES (p_user_id, left(coalesce(nullif(p_name, ''), 'فضای کاری'), 160),
            'ws-' || replace(gen_random_uuid()::text, '-', ''))
    RETURNING id INTO v_id;
  END IF;
  PERFORM public.app_ensure_owner_membership(v_id, p_user_id);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.app_bootstrap_owner_workspace(
  p_user_id text,
  p_name text,
  p_eligibility_hash text,
  p_plan_id uuid,
  p_entitlement jsonb,
  p_trial_ends_at timestamptz,
  p_subscription_status text,
  p_billing_interval text,
  p_period_ends_at timestamptz,
  p_only_if_new_claim boolean
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_workspace_id uuid;
  v_claim_id uuid;
  v_new_claim boolean := false;
BEGIN
  v_workspace_id := public.app_ensure_owned_workspace(p_user_id, p_name);
  IF NOT EXISTS (SELECT 1 FROM public.workspace_subscriptions s WHERE s.workspace_id = v_workspace_id) THEN
    INSERT INTO public.trial_claims(owner_eligibility_hash, workspace_id, owner_user_id, profile_types, status, ends_at, entitlement_snapshot)
    VALUES (p_eligibility_hash, v_workspace_id, p_user_id,
            ARRAY['insurance','services','products']::text[], 'active', p_trial_ends_at, p_entitlement)
    ON CONFLICT (owner_eligibility_hash) DO NOTHING
    RETURNING id INTO v_claim_id;
    v_new_claim := v_claim_id IS NOT NULL;
    IF v_claim_id IS NULL THEN
      SELECT t.id INTO v_claim_id FROM public.trial_claims t
      WHERE t.owner_eligibility_hash = p_eligibility_hash;
    END IF;
    IF v_claim_id IS NOT NULL AND (v_new_claim OR NOT p_only_if_new_claim) THEN
      INSERT INTO public.workspace_subscriptions(workspace_id, plan_id, status, billing_interval, currency_code, amount_minor, entitlement_snapshot, starts_at, current_period_starts_at, current_period_ends_at, trial_claim_id, created_by)
      VALUES (v_workspace_id, p_plan_id, p_subscription_status, p_billing_interval, 'IRR', 0, p_entitlement,
              now(), now(), p_period_ends_at, v_claim_id, p_user_id);
      IF v_new_claim THEN
        INSERT INTO public.trial_events(trial_claim_id, event_type, actor_user_id, metadata)
        VALUES (v_claim_id, 'started', p_user_id, '{"source":"public_signup","planCode":"trial-3d"}'::jsonb);
      END IF;
    END IF;
    INSERT INTO public.subscriptions(user_id, starts_at, expires_at, created_by, workspace_id)
    VALUES (p_user_id, now(), p_trial_ends_at, p_user_id, v_workspace_id)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN v_workspace_id;
END $$;

REVOKE ALL ON FUNCTION public.app_ensure_owner_membership(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_ensure_owned_workspace(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_bootstrap_owner_workspace(text, text, text, uuid, jsonb, timestamptz, text, text, timestamptz, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ensure_owner_membership(uuid, text) TO app_preview_runtime;
GRANT EXECUTE ON FUNCTION public.app_ensure_owned_workspace(text, text) TO app_preview_runtime;
GRANT EXECUTE ON FUNCTION public.app_bootstrap_owner_workspace(text, text, text, uuid, jsonb, timestamptz, text, text, timestamptz, boolean) TO app_preview_runtime;
