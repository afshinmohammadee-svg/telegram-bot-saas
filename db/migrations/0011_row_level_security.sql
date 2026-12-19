-- 0011: tenant-aware RLS for the existing Preview schema.
-- Runtime requests must SET LOCAL ROLE app_preview_runtime and initialize
-- request-scoped app.* settings before executing application queries.
-- Do not FORCE RLS: migrations and SECURITY DEFINER helpers run as owner.
CREATE OR REPLACE FUNCTION public.app_current_context()
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT NULLIF(jsonb_strip_nulls(jsonb_build_object(
    'user_id', NULLIF(current_setting('app.user_id', true), ''),
    'public_slug', NULLIF(current_setting('app.public_slug', true), ''),
    'channel_account_id', NULLIF(current_setting('app.channel_account_id', true), ''),
    'external_account_id', NULLIF(current_setting('app.external_account_id', true), ''),
    'conversation_id', NULLIF(current_setting('app.conversation_id', true), ''),
    'customer_session_hash', NULLIF(current_setting('app.customer_session_hash', true), ''),
    'customer_portal_token_hash', NULLIF(current_setting('app.customer_portal_token_hash', true), ''),
    'management_platform', NULLIF(current_setting('app.management_platform', true), ''),
    'management_external_user_id', NULLIF(current_setting('app.management_external_user_id', true), ''),
    'management_token_hash', NULLIF(current_setting('app.management_token_hash', true), ''),
    'webhook_secret_hash', NULLIF(current_setting('app.webhook_secret_hash', true), ''),
    'management_webhook_secret_hash', NULLIF(current_setting('app.management_webhook_secret_hash', true), ''),
    'storefront_phone', NULLIF(current_setting('app.storefront_phone', true), ''),
    'instagram_state_hash', NULLIF(current_setting('app.instagram_state_hash', true), ''),
    'is_super_admin', CASE WHEN current_setting('app.is_super_admin', true) = 'true' THEN true ELSE NULL END
  )), '{}'::jsonb)
$$;

CREATE OR REPLACE FUNCTION public.app_is_super_admin()
RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$ SELECT COALESCE((public.app_current_context()->>'is_super_admin')::boolean, false) $$;

CREATE OR REPLACE FUNCTION public.app_is_workspace_member(target_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_is_super_admin()
    OR EXISTS (SELECT 1 FROM public.workspaces w
      WHERE w.id=target_workspace_id AND w.owner_user_id=public.app_current_context()->>'user_id')
    OR EXISTS (SELECT 1 FROM public.workspace_members m
      WHERE m.workspace_id=target_workspace_id AND m.user_id=public.app_current_context()->>'user_id')
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_workspace_private(target_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_is_workspace_member(target_workspace_id)
    OR EXISTS (SELECT 1 FROM public.channel_accounts ca
      WHERE ca.workspace_id=target_workspace_id
        AND (
          (ca.id::text=public.app_current_context()->>'channel_account_id'
            AND NULLIF(ca.webhook_secret_hash,'')=public.app_current_context()->>'webhook_secret_hash')
          OR (ca.channel='instagram'
            AND ca.external_account_id=public.app_current_context()->>'external_account_id')
        ))
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_workspace(target_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_can_access_workspace_private(target_workspace_id)
    OR EXISTS (SELECT 1 FROM public.workspaces w
      WHERE w.id=target_workspace_id AND w.slug=public.app_current_context()->>'public_slug')
$$;

CREATE OR REPLACE FUNCTION public.app_can_manage_workspace(target_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_is_super_admin()
    OR EXISTS (SELECT 1 FROM public.workspaces w
      WHERE w.id=target_workspace_id AND w.owner_user_id=public.app_current_context()->>'user_id')
    OR EXISTS (SELECT 1 FROM public.workspace_members m
      WHERE m.workspace_id=target_workspace_id
        AND m.user_id=public.app_current_context()->>'user_id'
        AND m.role IN ('owner','admin'))
$$;

CREATE OR REPLACE FUNCTION public.app_can_operate_workspace(target_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_is_super_admin()
    OR EXISTS (SELECT 1 FROM public.workspaces w
      WHERE w.id=target_workspace_id AND w.owner_user_id=public.app_current_context()->>'user_id')
    OR EXISTS (SELECT 1 FROM public.workspace_members m
      WHERE m.workspace_id=target_workspace_id
        AND m.user_id=public.app_current_context()->>'user_id'
        AND m.role IN ('owner','admin','operator'))
    OR EXISTS (SELECT 1 FROM public.channel_accounts ca
      WHERE ca.workspace_id=target_workspace_id
        AND (
          (ca.id::text=public.app_current_context()->>'channel_account_id'
            AND NULLIF(ca.webhook_secret_hash,'')=public.app_current_context()->>'webhook_secret_hash')
          OR (ca.channel='instagram'
            AND ca.external_account_id=public.app_current_context()->>'external_account_id')
        ))
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_bot(target_bot_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.bots b WHERE b.id=target_bot_id
    AND ((b.workspace_id IS NOT NULL AND public.app_can_access_workspace_private(b.workspace_id))
      OR (b.workspace_id IS NULL AND b.owner_id=public.app_current_context()->>'user_id')
      OR public.app_is_super_admin()))
$$;

CREATE OR REPLACE FUNCTION public.app_can_manage_bot(target_bot_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.bots b WHERE b.id=target_bot_id
    AND ((b.workspace_id IS NOT NULL AND public.app_can_manage_workspace(b.workspace_id))
      OR (b.workspace_id IS NULL AND b.owner_id=public.app_current_context()->>'user_id')
      OR public.app_is_super_admin()))
$$;

CREATE OR REPLACE FUNCTION public.app_can_operate_bot(target_bot_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.bots b WHERE b.id=target_bot_id
    AND ((b.workspace_id IS NOT NULL AND public.app_can_operate_workspace(b.workspace_id))
      OR (b.workspace_id IS NULL AND b.owner_id=public.app_current_context()->>'user_id')
      OR public.app_is_super_admin()))
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_channel_account(target_account_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT EXISTS (SELECT 1 FROM public.channel_accounts ca WHERE ca.id=target_account_id
    AND (
      public.app_is_workspace_member(ca.workspace_id)
      OR (ca.id::text=public.app_current_context()->>'channel_account_id'
        AND NULLIF(ca.webhook_secret_hash,'')=public.app_current_context()->>'webhook_secret_hash')
      OR (ca.channel='instagram'
        AND ca.external_account_id=public.app_current_context()->>'external_account_id')
    ))
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_access_conversation(target_conversation_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT EXISTS (SELECT 1 FROM public.channel_conversations cc
    WHERE cc.id=target_conversation_id AND
      (public.app_can_access_workspace_private(cc.workspace_id)
       OR public.app_can_access_channel_account(cc.channel_account_id)
       OR (cc.id::text=public.app_current_context()->>'conversation_id'
         AND cc.channel_account_id::text=public.app_current_context()->>'channel_account_id')))
    OR EXISTS (SELECT 1 FROM public.conversations c
      WHERE c.id=target_conversation_id AND public.app_can_access_bot(c.bot_id))
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_operate_conversation(target_conversation_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT EXISTS (SELECT 1 FROM public.channel_conversations cc
    WHERE cc.id=target_conversation_id AND
      (public.app_can_operate_workspace(cc.workspace_id)
       OR public.app_can_access_channel_account(cc.channel_account_id)
       ))
    OR EXISTS (SELECT 1 FROM public.conversations c
      WHERE c.id=target_conversation_id AND public.app_can_operate_bot(c.bot_id))
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_access_customer(target_customer_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.public_storefront_customers c
    WHERE c.id=target_customer_id AND
      (public.app_can_access_workspace_private(c.workspace_id)
       OR EXISTS (SELECT 1 FROM public.public_storefront_customer_sessions s
         WHERE s.customer_id=c.id
           AND s.token_hash=public.app_current_context()->>'customer_session_hash'
           AND s.revoked_at IS NULL AND s.expires_at>now())))
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_customer_portal_access(target_access_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.customer_portal_access a
    WHERE a.id=target_access_id AND
      (public.app_can_access_workspace_private(a.workspace_id)
       OR (a.token_hash=public.app_current_context()->>'customer_portal_token_hash'
         AND a.revoked_at IS NULL AND a.expires_at>now())))
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_customer_portal_lead(target_lead_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.customer_portal_access a
    WHERE a.crm_lead_id=target_lead_id
      AND a.token_hash=public.app_current_context()->>'customer_portal_token_hash'
      AND a.revoked_at IS NULL AND a.expires_at>now())
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_trial_claim(target_claim_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.trial_claims t WHERE t.id=target_claim_id
    AND (public.app_can_access_workspace_private(t.workspace_id)
      OR t.owner_user_id=public.app_current_context()->>'user_id'
      OR public.app_is_super_admin()))
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_license(target_license_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.licenses l WHERE l.id=target_license_id
    AND (public.app_can_access_workspace_private(l.workspace_id)
      OR l.user_id=public.app_current_context()->>'user_id'
      OR public.app_is_super_admin()))
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_notification(target_notification_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.notifications n WHERE n.id=target_notification_id
    AND (n.user_id=public.app_current_context()->>'user_id' OR public.app_is_super_admin()))
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_management_platform(target_platform text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT public.app_is_super_admin()
    OR EXISTS (SELECT 1 FROM public.central_bot_integrations c
      WHERE c.platform=target_platform AND c.status='active'
        AND c.webhook_secret_hash=public.app_current_context()->>'management_webhook_secret_hash'
        AND public.app_current_context()->>'management_platform'=target_platform)
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_read_central_bot_integration(target_platform text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT public.app_can_access_management_platform(target_platform)
    OR EXISTS (SELECT 1 FROM public.workspaces w
      JOIN public.management_channel_accounts m ON m.user_id=w.owner_user_id
      WHERE m.platform=target_platform AND public.app_can_access_workspace_private(w.id))
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_access_management_account(target_platform text,target_external_user_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT EXISTS (SELECT 1 FROM public.management_channel_accounts m
    WHERE m.platform=target_platform AND m.external_user_id=target_external_user_id
      AND (m.user_id=public.app_current_context()->>'user_id'
        OR (m.platform=public.app_current_context()->>'management_platform'
          AND m.external_user_id=public.app_current_context()->>'management_external_user_id'
          AND public.app_can_access_management_platform(m.platform))
        OR EXISTS (SELECT 1 FROM public.workspaces w
          WHERE w.owner_user_id=m.user_id AND public.app_can_access_workspace_private(w.id))))
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_public_storefront_workspace(target_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.workspaces w
    WHERE w.id=target_workspace_id AND w.slug=public.app_current_context()->>'public_slug')
$$;

CREATE OR REPLACE FUNCTION public.app_can_submit_storefront_request(target_workspace_id uuid,target_customer_id uuid,target_conversation_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_can_public_storefront_workspace(target_workspace_id)
    AND (
      (target_customer_id IS NOT NULL AND public.app_can_access_customer(target_customer_id))
      OR (target_conversation_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.channel_conversations cc
        WHERE cc.id=target_conversation_id AND cc.workspace_id=target_workspace_id
          AND cc.id::text=public.app_current_context()->>'conversation_id'
          AND cc.channel_account_id::text=public.app_current_context()->>'channel_account_id'))
    )
$$;


CREATE OR REPLACE FUNCTION public.app_can_access_customer_portal_workspace(target_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT EXISTS (SELECT 1 FROM public.customer_portal_access a
    WHERE a.workspace_id=target_workspace_id
      AND a.token_hash=public.app_current_context()->>'customer_portal_token_hash'
      AND a.revoked_at IS NULL AND a.expires_at>now())
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_access_customer_portal_contact(target_contact_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT EXISTS (SELECT 1 FROM public.crm_leads l
    WHERE l.contact_id=target_contact_id AND public.app_can_access_customer_portal_lead(l.id))
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_access_customer_portal_visitor(target_visitor_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT EXISTS (SELECT 1 FROM public.crm_leads l
    WHERE l.visitor_id=target_visitor_id AND public.app_can_access_customer_portal_lead(l.id))
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_access_customer_portal_reservation(target_workspace_id uuid,target_channel text,target_external_customer_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT EXISTS (
    SELECT 1 FROM public.customer_portal_access a
    JOIN public.crm_leads l ON l.id=a.crm_lead_id AND l.workspace_id=a.workspace_id
    LEFT JOIN public.channel_contacts c ON c.id=l.contact_id
    LEFT JOIN public.bot_visitors v ON v.id=l.visitor_id
    WHERE a.workspace_id=target_workspace_id
      AND a.token_hash=public.app_current_context()->>'customer_portal_token_hash'
      AND a.revoked_at IS NULL AND a.expires_at>now()
      AND target_channel=COALESCE(c.channel,'telegram')
      AND target_external_customer_id=COALESCE(c.external_customer_id,v.chat_id::text)
  )
$rls$;

CREATE OR REPLACE FUNCTION public.app_get_workspace_entitlements(target_workspace_id uuid)
RETURNS TABLE(features jsonb,max_bots integer,max_menus integer,max_visitors bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $rls$
  SELECT p.features,p.max_bots,p.max_menus,p.max_visitors
  FROM public.workspace_subscriptions s
  JOIN public.license_plans p ON p.id=s.plan_id
  WHERE s.workspace_id=target_workspace_id
    AND (public.app_can_access_workspace_private(target_workspace_id)
      OR public.app_can_public_storefront_workspace(target_workspace_id))
    AND s.status IN ('trialing','active')
    AND (s.current_period_starts_at IS NULL OR s.current_period_starts_at<=now())
    AND (s.current_period_ends_at IS NULL OR s.current_period_ends_at>now())
  ORDER BY s.created_at DESC LIMIT 1
$rls$;

CREATE OR REPLACE FUNCTION public.app_can_access_customer_portal_request(target_workspace_id uuid,target_lead_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_can_access_workspace_private(target_workspace_id)
    OR public.app_can_access_customer_portal_lead(target_lead_id)
$$;

CREATE OR REPLACE FUNCTION public.app_can_access_notification_delivery(target_notification_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_can_access_notification(target_notification_id)
$$;

-- Helpers are callable by the restricted runtime role, not by arbitrary PUBLIC roles.
REVOKE ALL ON FUNCTION public.app_current_context() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_current_context() TO app_preview_runtime;
DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'app_is_super_admin()','app_is_workspace_member(uuid)',
    'app_can_access_workspace_private(uuid)','app_can_access_workspace(uuid)',
    'app_can_manage_workspace(uuid)','app_can_operate_workspace(uuid)',
    'app_can_access_bot(uuid)','app_can_manage_bot(uuid)','app_can_operate_bot(uuid)',
    'app_can_access_channel_account(uuid)','app_can_access_conversation(uuid)',
    'app_can_operate_conversation(uuid)','app_can_access_customer(uuid)',
    'app_can_access_customer_portal_access(uuid)','app_can_access_customer_portal_lead(uuid)',
    'app_can_access_trial_claim(uuid)','app_can_access_license(uuid)',
    'app_can_access_notification(uuid)','app_can_access_management_platform(text)',
    'app_can_access_management_account(text,text)','app_can_read_central_bot_integration(text)','app_can_public_storefront_workspace(uuid)',
    'app_can_submit_storefront_request(uuid,uuid,uuid)',
    'app_can_access_customer_portal_request(uuid,uuid)',
    'app_can_access_customer_portal_workspace(uuid)','app_can_access_customer_portal_contact(uuid)',
    'app_can_access_customer_portal_visitor(uuid)','app_can_access_customer_portal_reservation(uuid,text,text)',
    'app_get_workspace_entitlements(uuid)',
    'app_can_access_notification_delivery(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC',fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO app_preview_runtime',fn);
  END LOOP;
END $$;

-- Workspace root and membership.
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspaces_read ON public.workspaces;
DROP POLICY IF EXISTS workspaces_insert ON public.workspaces;
DROP POLICY IF EXISTS workspaces_update ON public.workspaces;
DROP POLICY IF EXISTS workspaces_delete ON public.workspaces;
CREATE POLICY workspaces_read ON public.workspaces FOR SELECT USING (public.app_can_access_workspace(id) OR public.app_can_access_customer_portal_workspace(id));
CREATE POLICY workspaces_insert ON public.workspaces FOR INSERT WITH CHECK (
  owner_user_id=public.app_current_context()->>'user_id' OR public.app_is_super_admin());
CREATE POLICY workspaces_update ON public.workspaces FOR UPDATE USING (public.app_can_manage_workspace(id))
  WITH CHECK (public.app_can_manage_workspace(id));
CREATE POLICY workspaces_delete ON public.workspaces FOR DELETE USING (public.app_is_super_admin());

ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_members_read ON public.workspace_members;
DROP POLICY IF EXISTS workspace_members_write ON public.workspace_members;
CREATE POLICY workspace_members_read ON public.workspace_members FOR SELECT USING (
  user_id=public.app_current_context()->>'user_id' OR public.app_can_access_workspace_private(workspace_id));
CREATE POLICY workspace_members_write ON public.workspace_members FOR ALL USING (public.app_can_manage_workspace(workspace_id))
  WITH CHECK (public.app_can_manage_workspace(workspace_id));

-- Manager-only workspace configuration and data.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'automation_rules','workspace_ai_settings','workspace_competitor_price_observations',
    'workspace_competitor_sources','workspace_knowledge_documents','workspace_addons'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_read',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_write',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (public.app_can_access_workspace_private(workspace_id))',t||'_read',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (public.app_can_manage_workspace(workspace_id)) WITH CHECK (public.app_can_manage_workspace(workspace_id))',t||'_write',t);
  END LOOP;
END $$;

-- Operational workspace records. Operators may work with these records; viewers remain read-only.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'automation_runs','crm_leads','followup_jobs','workspace_ai_decisions',
    'workspace_ai_usage_daily','workspace_ai_usage_events','workspace_usage_counters'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_read',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_write',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (public.app_can_access_workspace_private(workspace_id))',t||'_read',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (public.app_can_operate_workspace(workspace_id)) WITH CHECK (public.app_can_operate_workspace(workspace_id))',t||'_write',t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS crm_leads_customer_portal_read ON public.crm_leads;
CREATE POLICY crm_leads_customer_portal_read ON public.crm_leads FOR SELECT USING (public.app_can_access_customer_portal_lead(id));

-- Public storefront can read only the public business presentation, never private AI/CRM settings.
ALTER TABLE public.business_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS business_profiles_read ON public.business_profiles;
DROP POLICY IF EXISTS business_profiles_write ON public.business_profiles;
CREATE POLICY business_profiles_read ON public.business_profiles FOR SELECT USING (public.app_can_access_workspace(workspace_id));
CREATE POLICY business_profiles_write ON public.business_profiles FOR ALL USING (public.app_can_manage_workspace(workspace_id))
  WITH CHECK (public.app_can_manage_workspace(workspace_id));

ALTER TABLE public.workspace_catalog_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_catalog_items_read ON public.workspace_catalog_items;
DROP POLICY IF EXISTS workspace_catalog_items_write ON public.workspace_catalog_items;
CREATE POLICY workspace_catalog_items_read ON public.workspace_catalog_items FOR SELECT USING (public.app_can_access_workspace_private(workspace_id));
CREATE POLICY workspace_catalog_items_write ON public.workspace_catalog_items FOR ALL USING (public.app_can_manage_workspace(workspace_id))
  WITH CHECK (public.app_can_manage_workspace(workspace_id));

ALTER TABLE public.workspace_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_subscriptions_read ON public.workspace_subscriptions;
DROP POLICY IF EXISTS workspace_subscriptions_write ON public.workspace_subscriptions;
CREATE POLICY workspace_subscriptions_read ON public.workspace_subscriptions FOR SELECT USING (public.app_can_access_workspace_private(workspace_id));
CREATE POLICY workspace_subscriptions_write ON public.workspace_subscriptions FOR ALL USING (public.app_can_manage_workspace(workspace_id))
  WITH CHECK (public.app_can_manage_workspace(workspace_id));

-- Bots and bot-owned legacy tables.
ALTER TABLE public.bots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bots_read ON public.bots;
DROP POLICY IF EXISTS bots_insert ON public.bots;
DROP POLICY IF EXISTS bots_update ON public.bots;
DROP POLICY IF EXISTS bots_delete ON public.bots;
CREATE POLICY bots_read ON public.bots FOR SELECT USING (public.app_can_access_bot(id) OR (workspace_id IS NOT NULL AND (public.app_can_public_storefront_workspace(workspace_id) OR public.app_can_access_customer_portal_workspace(workspace_id))));
CREATE POLICY bots_insert ON public.bots FOR INSERT WITH CHECK (
  (workspace_id IS NOT NULL AND public.app_can_manage_workspace(workspace_id))
  OR (workspace_id IS NULL AND owner_id=public.app_current_context()->>'user_id'));
CREATE POLICY bots_update ON public.bots FOR UPDATE USING (public.app_can_manage_bot(id))
  WITH CHECK ((workspace_id IS NOT NULL AND public.app_can_manage_workspace(workspace_id))
    OR (workspace_id IS NULL AND owner_id=public.app_current_context()->>'user_id'));
CREATE POLICY bots_delete ON public.bots FOR DELETE USING (public.app_can_manage_bot(id));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'auto_replies','bot_admins','bot_images','bot_menu_appearance','bot_menus',
    'bot_secrets','bot_start_links'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_scope',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (public.app_can_access_bot(bot_id)) WITH CHECK (public.app_can_manage_bot(bot_id))',t||'_scope',t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['bot_visitor_menu_state','bot_visitors','telegram_updates'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_scope',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (public.app_can_access_bot(bot_id)) WITH CHECK (public.app_can_operate_bot(bot_id))',t||'_scope',t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS bot_visitors_customer_portal_read ON public.bot_visitors;
CREATE POLICY bot_visitors_customer_portal_read ON public.bot_visitors FOR SELECT USING (public.app_can_access_customer_portal_visitor(id));

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS conversations_scope ON public.conversations;
CREATE POLICY conversations_scope ON public.conversations FOR ALL USING (public.app_can_access_bot(bot_id))
  WITH CHECK (public.app_can_operate_bot(bot_id));
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS messages_scope ON public.messages;
CREATE POLICY messages_scope ON public.messages FOR ALL USING (public.app_can_access_conversation(conversation_id))
  WITH CHECK (public.app_can_operate_conversation(conversation_id));

ALTER TABLE public.management_menu_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS management_menu_sessions_scope ON public.management_menu_sessions;
CREATE POLICY management_menu_sessions_scope ON public.management_menu_sessions FOR ALL USING (
  user_id=public.app_current_context()->>'user_id' OR public.app_can_access_bot(bot_id))
  WITH CHECK (user_id=public.app_current_context()->>'user_id' OR public.app_can_manage_bot(bot_id));

ALTER TABLE public.visitor_message_forward_map ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS visitor_message_forward_map_scope ON public.visitor_message_forward_map;
CREATE POLICY visitor_message_forward_map_scope ON public.visitor_message_forward_map FOR ALL USING (
  owner_user_id=public.app_current_context()->>'user_id' OR public.app_can_access_bot(bot_id))
  WITH CHECK (owner_user_id=public.app_current_context()->>'user_id' OR public.app_can_operate_bot(bot_id));

-- Unified channel data and webhook ingestion.
ALTER TABLE public.channel_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS channel_accounts_read ON public.channel_accounts;
DROP POLICY IF EXISTS channel_accounts_write ON public.channel_accounts;
CREATE POLICY channel_accounts_read ON public.channel_accounts FOR SELECT USING (public.app_can_access_channel_account(id));
CREATE POLICY channel_accounts_write ON public.channel_accounts FOR ALL USING (public.app_can_manage_workspace(workspace_id))
  WITH CHECK (public.app_can_manage_workspace(workspace_id));

ALTER TABLE public.channel_contacts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS channel_contacts_read ON public.channel_contacts;
DROP POLICY IF EXISTS channel_contacts_write ON public.channel_contacts;
CREATE POLICY channel_contacts_read ON public.channel_contacts FOR SELECT USING (
  public.app_can_access_workspace_private(workspace_id)
  OR public.app_can_access_customer_portal_contact(id)
  OR EXISTS (SELECT 1 FROM public.channel_conversations cc
    WHERE cc.contact_id=channel_contacts.id
      AND cc.id::text=public.app_current_context()->>'conversation_id'
      AND cc.channel_account_id::text=public.app_current_context()->>'channel_account_id'));
CREATE POLICY channel_contacts_write ON public.channel_contacts FOR ALL USING (public.app_can_operate_workspace(workspace_id))
  WITH CHECK (public.app_can_operate_workspace(workspace_id));

ALTER TABLE public.channel_conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS channel_conversations_read ON public.channel_conversations;
DROP POLICY IF EXISTS channel_conversations_write ON public.channel_conversations;
CREATE POLICY channel_conversations_read ON public.channel_conversations FOR SELECT USING (
  public.app_can_access_workspace_private(workspace_id)
  OR (id::text=public.app_current_context()->>'conversation_id'
    AND channel_account_id::text=public.app_current_context()->>'channel_account_id'));
CREATE POLICY channel_conversations_write ON public.channel_conversations FOR ALL USING (public.app_can_operate_workspace(workspace_id))
  WITH CHECK (public.app_can_operate_workspace(workspace_id));

ALTER TABLE public.channel_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS channel_messages_scope ON public.channel_messages;
CREATE POLICY channel_messages_scope ON public.channel_messages FOR ALL USING (public.app_can_access_conversation(conversation_id))
  WITH CHECK (public.app_can_operate_conversation(conversation_id));

ALTER TABLE public.channel_webhook_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS channel_webhook_events_scope ON public.channel_webhook_events;
CREATE POLICY channel_webhook_events_scope ON public.channel_webhook_events FOR ALL USING (public.app_can_access_channel_account(channel_account_id))
  WITH CHECK (public.app_can_access_channel_account(channel_account_id));

-- Orders and reservations: customers may create their own storefront orders; staff may process records.
ALTER TABLE public.business_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS business_orders_read ON public.business_orders;
DROP POLICY IF EXISTS business_orders_insert ON public.business_orders;
DROP POLICY IF EXISTS business_orders_update ON public.business_orders;
DROP POLICY IF EXISTS business_orders_delete ON public.business_orders;
CREATE POLICY business_orders_read ON public.business_orders FOR SELECT USING (
  public.app_can_access_workspace_private(workspace_id)
  OR (crm_lead_id IS NOT NULL AND public.app_can_access_customer_portal_lead(crm_lead_id))
  OR (customer_id IS NOT NULL AND public.app_can_access_customer(customer_id))
  OR (conversation_id IS NOT NULL AND public.app_can_access_conversation(conversation_id)));
CREATE POLICY business_orders_insert ON public.business_orders FOR INSERT WITH CHECK (
  public.app_can_operate_workspace(workspace_id)
  OR public.app_can_submit_storefront_request(workspace_id,customer_id,conversation_id));
CREATE POLICY business_orders_update ON public.business_orders FOR UPDATE USING (public.app_can_operate_workspace(workspace_id))
  WITH CHECK (public.app_can_operate_workspace(workspace_id));
CREATE POLICY business_orders_delete ON public.business_orders FOR DELETE USING (public.app_can_manage_workspace(workspace_id));

ALTER TABLE public.business_reservations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS business_reservations_read ON public.business_reservations;
DROP POLICY IF EXISTS business_reservations_insert ON public.business_reservations;
DROP POLICY IF EXISTS business_reservations_update ON public.business_reservations;
DROP POLICY IF EXISTS business_reservations_delete ON public.business_reservations;
CREATE POLICY business_reservations_read ON public.business_reservations FOR SELECT USING (public.app_can_access_workspace_private(workspace_id) OR public.app_can_access_customer_portal_reservation(workspace_id,channel,external_customer_id));
CREATE POLICY business_reservations_insert ON public.business_reservations FOR INSERT WITH CHECK (
  public.app_can_operate_workspace(workspace_id)
  OR (conversation_id IS NOT NULL AND public.app_can_operate_conversation(conversation_id)));
CREATE POLICY business_reservations_update ON public.business_reservations FOR UPDATE USING (public.app_can_operate_workspace(workspace_id))
  WITH CHECK (public.app_can_operate_workspace(workspace_id));
CREATE POLICY business_reservations_delete ON public.business_reservations FOR DELETE USING (public.app_can_manage_workspace(workspace_id));

-- Customer portal access is token-scoped; the token never grants workspace-wide access.
ALTER TABLE public.customer_portal_access ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS customer_portal_access_read ON public.customer_portal_access;
DROP POLICY IF EXISTS customer_portal_access_write ON public.customer_portal_access;
CREATE POLICY customer_portal_access_read ON public.customer_portal_access FOR SELECT USING (
  public.app_can_access_workspace_private(workspace_id) OR public.app_can_access_customer_portal_access(id));
CREATE POLICY customer_portal_access_write ON public.customer_portal_access FOR ALL USING (public.app_can_manage_workspace(workspace_id))
  WITH CHECK (public.app_can_manage_workspace(workspace_id));

ALTER TABLE public.customer_portal_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS customer_portal_requests_read ON public.customer_portal_requests;
DROP POLICY IF EXISTS customer_portal_requests_insert ON public.customer_portal_requests;
DROP POLICY IF EXISTS customer_portal_requests_update ON public.customer_portal_requests;
DROP POLICY IF EXISTS customer_portal_requests_delete ON public.customer_portal_requests;
CREATE POLICY customer_portal_requests_read ON public.customer_portal_requests FOR SELECT USING (
  public.app_can_access_customer_portal_request(workspace_id,crm_lead_id));
CREATE POLICY customer_portal_requests_insert ON public.customer_portal_requests FOR INSERT WITH CHECK (
  public.app_can_manage_workspace(workspace_id) OR public.app_can_access_customer_portal_lead(crm_lead_id));
CREATE POLICY customer_portal_requests_update ON public.customer_portal_requests FOR UPDATE USING (public.app_can_operate_workspace(workspace_id))
  WITH CHECK (public.app_can_operate_workspace(workspace_id));
CREATE POLICY customer_portal_requests_delete ON public.customer_portal_requests FOR DELETE USING (public.app_can_manage_workspace(workspace_id));

-- Public storefront: scope anonymous writes to the requested slug, phone, customer session, or signed visitor conversation.
ALTER TABLE public.public_storefront_customer_otps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_storefront_customer_otps_scope ON public.public_storefront_customer_otps;
DROP POLICY IF EXISTS public_storefront_customer_otps_scope ON public.public_storefront_customer_otps;
DROP POLICY IF EXISTS public_storefront_customer_otps_read ON public.public_storefront_customer_otps;
DROP POLICY IF EXISTS public_storefront_customer_otps_insert ON public.public_storefront_customer_otps;
DROP POLICY IF EXISTS public_storefront_customer_otps_update ON public.public_storefront_customer_otps;
DROP POLICY IF EXISTS public_storefront_customer_otps_delete ON public.public_storefront_customer_otps;
CREATE POLICY public_storefront_customer_otps_read ON public.public_storefront_customer_otps FOR SELECT USING (
  (public.app_can_public_storefront_workspace(workspace_id) AND phone=public.app_current_context()->>'storefront_phone')
  OR public.app_can_access_workspace_private(workspace_id));
CREATE POLICY public_storefront_customer_otps_insert ON public.public_storefront_customer_otps FOR INSERT WITH CHECK (
  (public.app_can_public_storefront_workspace(workspace_id) AND phone=public.app_current_context()->>'storefront_phone')
  OR public.app_can_manage_workspace(workspace_id));
CREATE POLICY public_storefront_customer_otps_update ON public.public_storefront_customer_otps FOR UPDATE USING (
  (public.app_can_public_storefront_workspace(workspace_id) AND phone=public.app_current_context()->>'storefront_phone')
  OR public.app_can_operate_workspace(workspace_id)) WITH CHECK (
  (public.app_can_public_storefront_workspace(workspace_id) AND phone=public.app_current_context()->>'storefront_phone')
  OR public.app_can_operate_workspace(workspace_id));
CREATE POLICY public_storefront_customer_otps_delete ON public.public_storefront_customer_otps FOR DELETE USING (public.app_can_manage_workspace(workspace_id));

ALTER TABLE public.public_storefront_customers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_storefront_customers_read ON public.public_storefront_customers;
DROP POLICY IF EXISTS public_storefront_customers_insert ON public.public_storefront_customers;
DROP POLICY IF EXISTS public_storefront_customers_update ON public.public_storefront_customers;
DROP POLICY IF EXISTS public_storefront_customers_delete ON public.public_storefront_customers;
CREATE POLICY public_storefront_customers_read ON public.public_storefront_customers FOR SELECT USING (
  public.app_can_access_workspace_private(workspace_id)
  OR public.app_can_access_customer(id)
  OR (public.app_can_public_storefront_workspace(workspace_id)
      AND phone=public.app_current_context()->>'storefront_phone'));
CREATE POLICY public_storefront_customers_insert ON public.public_storefront_customers FOR INSERT WITH CHECK (
  public.app_can_public_storefront_workspace(workspace_id) AND phone=public.app_current_context()->>'storefront_phone');
CREATE POLICY public_storefront_customers_update ON public.public_storefront_customers FOR UPDATE USING (
  public.app_can_access_workspace_private(workspace_id)
  OR (public.app_can_public_storefront_workspace(workspace_id) AND phone=public.app_current_context()->>'storefront_phone'))
  WITH CHECK (public.app_can_access_workspace_private(workspace_id)
  OR (public.app_can_public_storefront_workspace(workspace_id) AND phone=public.app_current_context()->>'storefront_phone'));
CREATE POLICY public_storefront_customers_delete ON public.public_storefront_customers FOR DELETE USING (public.app_can_manage_workspace(workspace_id));

ALTER TABLE public.public_storefront_customer_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_storefront_customer_sessions_read ON public.public_storefront_customer_sessions;
DROP POLICY IF EXISTS public_storefront_customer_sessions_insert ON public.public_storefront_customer_sessions;
DROP POLICY IF EXISTS public_storefront_customer_sessions_update ON public.public_storefront_customer_sessions;
DROP POLICY IF EXISTS public_storefront_customer_sessions_delete ON public.public_storefront_customer_sessions;
CREATE POLICY public_storefront_customer_sessions_read ON public.public_storefront_customer_sessions FOR SELECT USING (
  token_hash=public.app_current_context()->>'customer_session_hash'
  OR EXISTS (SELECT 1 FROM public.public_storefront_customers c
    WHERE c.id=customer_id AND public.app_can_access_workspace_private(c.workspace_id)));
CREATE POLICY public_storefront_customer_sessions_insert ON public.public_storefront_customer_sessions FOR INSERT WITH CHECK (
  token_hash=public.app_current_context()->>'customer_session_hash'
  AND EXISTS (SELECT 1 FROM public.public_storefront_customers c
    WHERE c.id=customer_id AND public.app_can_public_storefront_workspace(c.workspace_id)
      AND c.phone=public.app_current_context()->>'storefront_phone'));
CREATE POLICY public_storefront_customer_sessions_update ON public.public_storefront_customer_sessions FOR UPDATE USING (
  token_hash=public.app_current_context()->>'customer_session_hash')
  WITH CHECK (token_hash=public.app_current_context()->>'customer_session_hash');
CREATE POLICY public_storefront_customer_sessions_delete ON public.public_storefront_customer_sessions FOR DELETE USING (
  token_hash=public.app_current_context()->>'customer_session_hash');

ALTER TABLE public.public_storefront_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_storefront_requests_read ON public.public_storefront_requests;
DROP POLICY IF EXISTS public_storefront_requests_insert ON public.public_storefront_requests;
DROP POLICY IF EXISTS public_storefront_requests_update ON public.public_storefront_requests;
DROP POLICY IF EXISTS public_storefront_requests_delete ON public.public_storefront_requests;
CREATE POLICY public_storefront_requests_read ON public.public_storefront_requests FOR SELECT USING (
  public.app_can_access_workspace_private(workspace_id)
  OR (customer_id IS NOT NULL AND public.app_can_access_customer(customer_id))
  OR (conversation_id IS NOT NULL AND public.app_can_access_conversation(conversation_id)));
CREATE POLICY public_storefront_requests_insert ON public.public_storefront_requests FOR INSERT WITH CHECK (
  public.app_can_operate_workspace(workspace_id)
  OR public.app_can_submit_storefront_request(workspace_id,customer_id,conversation_id));
CREATE POLICY public_storefront_requests_update ON public.public_storefront_requests FOR UPDATE USING (public.app_can_operate_workspace(workspace_id))
  WITH CHECK (public.app_can_operate_workspace(workspace_id));
CREATE POLICY public_storefront_requests_delete ON public.public_storefront_requests FOR DELETE USING (public.app_can_manage_workspace(workspace_id));

-- User-scoped records and Better Auth-adjacent application records.
ALTER TABLE public.customer_telegram_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS customer_telegram_accounts_scope ON public.customer_telegram_accounts;
CREATE POLICY customer_telegram_accounts_scope ON public.customer_telegram_accounts FOR ALL USING (
  user_id=public.app_current_context()->>'user_id' OR public.app_is_super_admin())
  WITH CHECK (user_id=public.app_current_context()->>'user_id' OR public.app_is_super_admin());

ALTER TABLE public.management_channel_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS management_channel_accounts_read ON public.management_channel_accounts;
DROP POLICY IF EXISTS management_channel_accounts_write ON public.management_channel_accounts;
CREATE POLICY management_channel_accounts_read ON public.management_channel_accounts FOR SELECT USING (
  user_id=public.app_current_context()->>'user_id'
  OR (platform=public.app_current_context()->>'management_platform'
      AND external_user_id=public.app_current_context()->>'management_external_user_id'
      AND public.app_can_access_management_platform(platform))
  OR public.app_is_super_admin());
CREATE POLICY management_channel_accounts_write ON public.management_channel_accounts FOR ALL USING (
  user_id=public.app_current_context()->>'user_id'
  OR public.app_can_access_management_account(platform,external_user_id)
  OR public.app_is_super_admin())
  WITH CHECK (user_id=public.app_current_context()->>'user_id' OR public.app_is_super_admin());

ALTER TABLE public.management_channel_updates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS management_channel_updates_scope ON public.management_channel_updates;
CREATE POLICY management_channel_updates_scope ON public.management_channel_updates FOR ALL USING (
  public.app_can_access_management_platform(platform))
  WITH CHECK (public.app_can_access_management_platform(platform));

ALTER TABLE public.management_telegram_updates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS management_telegram_updates_scope ON public.management_telegram_updates;
CREATE POLICY management_telegram_updates_scope ON public.management_telegram_updates FOR ALL USING (
  public.app_can_access_management_platform('telegram'))
  WITH CHECK (public.app_can_access_management_platform('telegram'));

ALTER TABLE public.central_bot_integrations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS central_bot_integrations_read ON public.central_bot_integrations;
DROP POLICY IF EXISTS central_bot_integrations_write ON public.central_bot_integrations;
CREATE POLICY central_bot_integrations_read ON public.central_bot_integrations FOR SELECT USING (
  public.app_can_read_central_bot_integration(platform));
CREATE POLICY central_bot_integrations_write ON public.central_bot_integrations FOR ALL USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());

ALTER TABLE public.management_menu_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS management_menu_sessions_scope ON public.management_menu_sessions;
CREATE POLICY management_menu_sessions_scope ON public.management_menu_sessions FOR ALL USING (
  user_id=public.app_current_context()->>'user_id' OR public.app_can_access_bot(bot_id))
  WITH CHECK (user_id=public.app_current_context()->>'user_id' OR public.app_can_manage_bot(bot_id));

ALTER TABLE public.telegram_link_challenges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS telegram_link_challenges_read ON public.telegram_link_challenges;
DROP POLICY IF EXISTS telegram_link_challenges_insert ON public.telegram_link_challenges;
DROP POLICY IF EXISTS telegram_link_challenges_update ON public.telegram_link_challenges;
DROP POLICY IF EXISTS telegram_link_challenges_delete ON public.telegram_link_challenges;
CREATE POLICY telegram_link_challenges_read ON public.telegram_link_challenges FOR SELECT USING (
  user_id=public.app_current_context()->>'user_id'
  OR (token_hash=public.app_current_context()->>'management_token_hash'
      AND platform=public.app_current_context()->>'management_platform'
      AND public.app_can_access_management_platform(platform)));
CREATE POLICY telegram_link_challenges_insert ON public.telegram_link_challenges FOR INSERT WITH CHECK (
  user_id=public.app_current_context()->>'user_id');
CREATE POLICY telegram_link_challenges_update ON public.telegram_link_challenges FOR UPDATE USING (
  user_id=public.app_current_context()->>'user_id'
  OR (token_hash=public.app_current_context()->>'management_token_hash'
      AND platform=public.app_current_context()->>'management_platform'))
  WITH CHECK (user_id=public.app_current_context()->>'user_id'
  OR (token_hash=public.app_current_context()->>'management_token_hash'
      AND platform=public.app_current_context()->>'management_platform'
      AND public.app_can_access_management_platform(platform)));
CREATE POLICY telegram_link_challenges_delete ON public.telegram_link_challenges FOR DELETE USING (
  user_id=public.app_current_context()->>'user_id');

ALTER TABLE public.instagram_oauth_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS instagram_oauth_sessions_scope ON public.instagram_oauth_sessions;
CREATE POLICY instagram_oauth_sessions_scope ON public.instagram_oauth_sessions FOR ALL USING (
  user_id=public.app_current_context()->>'user_id'
  OR state_hash=public.app_current_context()->>'instagram_state_hash'
  OR public.app_is_super_admin())
  WITH CHECK (user_id=public.app_current_context()->>'user_id'
  OR state_hash=public.app_current_context()->>'instagram_state_hash'
  OR public.app_is_super_admin());

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notifications_scope ON public.notifications;
CREATE POLICY notifications_scope ON public.notifications FOR ALL USING (
  user_id=public.app_current_context()->>'user_id' OR public.app_is_super_admin())
  WITH CHECK (user_id=public.app_current_context()->>'user_id' OR public.app_is_super_admin());

ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notification_deliveries_scope ON public.notification_deliveries;
CREATE POLICY notification_deliveries_scope ON public.notification_deliveries FOR ALL USING (
  public.app_can_access_notification_delivery(notification_id))
  WITH CHECK (public.app_can_access_notification_delivery(notification_id));

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_logs_read ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_update ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_delete ON public.audit_logs;
CREATE POLICY audit_logs_read ON public.audit_logs FOR SELECT USING (public.app_is_super_admin());
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT WITH CHECK (
  actor_user_id=public.app_current_context()->>'user_id' OR public.app_is_super_admin());
CREATE POLICY audit_logs_update ON public.audit_logs FOR UPDATE USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());
CREATE POLICY audit_logs_delete ON public.audit_logs FOR DELETE USING (public.app_is_super_admin());

ALTER TABLE public.license_reminder_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS license_reminder_log_scope ON public.license_reminder_log;
CREATE POLICY license_reminder_log_scope ON public.license_reminder_log FOR ALL USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());

ALTER TABLE public.licenses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS licenses_read ON public.licenses;
DROP POLICY IF EXISTS licenses_write ON public.licenses;
CREATE POLICY licenses_read ON public.licenses FOR SELECT USING (public.app_can_access_license(id));
CREATE POLICY licenses_write ON public.licenses FOR ALL USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscriptions_read ON public.subscriptions;
DROP POLICY IF EXISTS subscriptions_insert ON public.subscriptions;
DROP POLICY IF EXISTS subscriptions_update ON public.subscriptions;
DROP POLICY IF EXISTS subscriptions_delete ON public.subscriptions;
CREATE POLICY subscriptions_read ON public.subscriptions FOR SELECT USING (
  user_id=public.app_current_context()->>'user_id'
  OR (workspace_id IS NOT NULL AND public.app_can_access_workspace_private(workspace_id))
  OR public.app_is_super_admin());
CREATE POLICY subscriptions_insert ON public.subscriptions FOR INSERT WITH CHECK (
  (user_id=public.app_current_context()->>'user_id'
    AND (workspace_id IS NULL OR public.app_can_access_workspace_private(workspace_id)))
  OR public.app_is_super_admin());
CREATE POLICY subscriptions_update ON public.subscriptions FOR UPDATE USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());
CREATE POLICY subscriptions_delete ON public.subscriptions FOR DELETE USING (public.app_is_super_admin());

ALTER TABLE public.trial_claims ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS trial_claims_read ON public.trial_claims;
DROP POLICY IF EXISTS trial_claims_insert ON public.trial_claims;
DROP POLICY IF EXISTS trial_claims_update ON public.trial_claims;
DROP POLICY IF EXISTS trial_claims_delete ON public.trial_claims;
CREATE POLICY trial_claims_read ON public.trial_claims FOR SELECT USING (
  public.app_can_access_trial_claim(id));
CREATE POLICY trial_claims_insert ON public.trial_claims FOR INSERT WITH CHECK (
  owner_user_id=public.app_current_context()->>'user_id'
  AND (workspace_id IS NULL OR public.app_can_access_workspace_private(workspace_id)));
CREATE POLICY trial_claims_update ON public.trial_claims FOR UPDATE USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());
CREATE POLICY trial_claims_delete ON public.trial_claims FOR DELETE USING (public.app_is_super_admin());

ALTER TABLE public.trial_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS trial_events_read ON public.trial_events;
DROP POLICY IF EXISTS trial_events_insert ON public.trial_events;
DROP POLICY IF EXISTS trial_events_update ON public.trial_events;
DROP POLICY IF EXISTS trial_events_delete ON public.trial_events;
CREATE POLICY trial_events_read ON public.trial_events FOR SELECT USING (
  public.app_can_access_trial_claim(trial_claim_id));
CREATE POLICY trial_events_insert ON public.trial_events FOR INSERT WITH CHECK (
  public.app_can_access_trial_claim(trial_claim_id)
  AND (actor_user_id=public.app_current_context()->>'user_id' OR public.app_is_super_admin()));
CREATE POLICY trial_events_update ON public.trial_events FOR UPDATE USING (public.app_is_super_admin())
  WITH CHECK (public.app_is_super_admin());
CREATE POLICY trial_events_delete ON public.trial_events FOR DELETE USING (public.app_is_super_admin());

-- Global plan and add-on catalogs are readable but writable only by Super Admin.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'addon_prices','addons','license_plans','plan_entitlements','plan_prices','plan_profile_eligibility'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_public_read',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_admin_write',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (true)',t||'_public_read',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (public.app_is_super_admin()) WITH CHECK (public.app_is_super_admin())',t||'_admin_write',t);
  END LOOP;
END $$;

-- Better Auth's user/session/account/verification tables intentionally remain outside RLS:
-- sign-in and session resolution run before an authenticated user context exists.
-- They are reachable only through the Worker, never from a browser/database client.
