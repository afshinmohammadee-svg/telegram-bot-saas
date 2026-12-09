-- Align database row-level access with the granular permissions enforced by the Worker APIs.
-- Existing operators without a versioned permission document retain the operational defaults.
CREATE OR REPLACE FUNCTION public.app_has_workspace_permission(target_workspace_id uuid, permission_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.workspaces w
      WHERE w.id=target_workspace_id
        AND w.owner_user_id=public.app_current_context()->>'user_id'
    )
    OR EXISTS (
      SELECT 1 FROM public.workspace_members m
      WHERE m.workspace_id=target_workspace_id
        AND m.user_id=public.app_current_context()->>'user_id'
        AND (
          m.role IN ('owner','admin')
          OR (
            m.role='operator'
            AND (
              (
                COALESCE(m.permissions,'{}'::jsonb)->'version' = '1'::jsonb
                AND COALESCE(m.permissions,'{}'::jsonb)->permission_key = 'true'::jsonb
              )
              OR (
                COALESCE(m.permissions,'{}'::jsonb)->'version' IS DISTINCT FROM '1'::jsonb
                AND permission_key = ANY(ARRAY[
                  'inbox.read','customers.read','crm.read','crm.write',
                  'orders.read','orders.create','orders.manage',
                  'reservations.read','reservations.manage',
                  'storefront_requests.read','storefront_requests.manage'
                ]::text[])
              )
            )
          )
        )
    )
$$;

CREATE OR REPLACE FUNCTION public.app_is_channel_webhook_for_workspace(target_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.channel_accounts ca
    WHERE ca.workspace_id=target_workspace_id
      AND (
        (
          ca.id::text=public.app_current_context()->>'channel_account_id'
          AND NULLIF(ca.webhook_secret_hash,'')=public.app_current_context()->>'webhook_secret_hash'
        )
        OR (
          ca.channel='instagram'
          AND ca.external_account_id=public.app_current_context()->>'external_account_id'
        )
      )
  )
$$;

CREATE OR REPLACE FUNCTION public.app_is_workspace_automation(target_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_is_channel_webhook_for_workspace(target_workspace_id)
    OR (
      NULLIF(public.app_current_context()->>'user_id','') IS NULL
      AND public.app_can_operate_workspace(target_workspace_id)
    )
$$;

REVOKE ALL ON FUNCTION public.app_has_workspace_permission(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_is_channel_webhook_for_workspace(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_is_workspace_automation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_has_workspace_permission(uuid,text) TO app_preview_runtime;
GRANT EXECUTE ON FUNCTION public.app_is_channel_webhook_for_workspace(uuid) TO app_preview_runtime;
GRANT EXECUTE ON FUNCTION public.app_is_workspace_automation(uuid) TO app_preview_runtime;

-- CRM: read and write are independent permissions; automation webhooks remain scoped.
DROP POLICY IF EXISTS crm_leads_read ON public.crm_leads;
DROP POLICY IF EXISTS crm_leads_write ON public.crm_leads;
DROP POLICY IF EXISTS crm_leads_insert ON public.crm_leads;
DROP POLICY IF EXISTS crm_leads_update ON public.crm_leads;
DROP POLICY IF EXISTS crm_leads_delete ON public.crm_leads;
CREATE POLICY crm_leads_read ON public.crm_leads FOR SELECT USING (
  public.app_has_workspace_permission(workspace_id,'crm.read')
  OR public.app_is_workspace_automation(workspace_id)
);
CREATE POLICY crm_leads_insert ON public.crm_leads FOR INSERT WITH CHECK (
  public.app_has_workspace_permission(workspace_id,'crm.write')
  OR public.app_is_workspace_automation(workspace_id)
);
CREATE POLICY crm_leads_update ON public.crm_leads FOR UPDATE
  USING (public.app_has_workspace_permission(workspace_id,'crm.write') OR public.app_is_workspace_automation(workspace_id))
  WITH CHECK (public.app_has_workspace_permission(workspace_id,'crm.write') OR public.app_is_workspace_automation(workspace_id));
CREATE POLICY crm_leads_delete ON public.crm_leads FOR DELETE USING (
  public.app_has_workspace_permission(workspace_id,'crm.write')
);

-- Orders: customer portal and public checkout remain available independently of staff permissions.
DROP POLICY IF EXISTS business_orders_read ON public.business_orders;
DROP POLICY IF EXISTS business_orders_insert ON public.business_orders;
DROP POLICY IF EXISTS business_orders_update ON public.business_orders;
DROP POLICY IF EXISTS business_orders_delete ON public.business_orders;
CREATE POLICY business_orders_read ON public.business_orders FOR SELECT USING (
  public.app_has_workspace_permission(workspace_id,'orders.read')
  OR public.app_is_workspace_automation(workspace_id)
  OR (crm_lead_id IS NOT NULL AND public.app_can_access_customer_portal_lead(crm_lead_id))
  OR (customer_id IS NOT NULL AND public.app_can_access_customer(customer_id))
  OR (conversation_id IS NOT NULL AND public.app_can_access_conversation(conversation_id))
);
CREATE POLICY business_orders_insert ON public.business_orders FOR INSERT WITH CHECK (
  public.app_has_workspace_permission(workspace_id,'orders.create')
  OR public.app_is_workspace_automation(workspace_id)
  OR public.app_can_submit_storefront_request(workspace_id,customer_id,conversation_id)
);
CREATE POLICY business_orders_update ON public.business_orders FOR UPDATE
  USING (public.app_has_workspace_permission(workspace_id,'orders.manage') OR public.app_is_workspace_automation(workspace_id))
  WITH CHECK (public.app_has_workspace_permission(workspace_id,'orders.manage') OR public.app_is_workspace_automation(workspace_id));
CREATE POLICY business_orders_delete ON public.business_orders FOR DELETE USING (
  public.app_has_workspace_permission(workspace_id,'orders.manage')
);

-- Reservations: a separate read/manage permission pair.
DROP POLICY IF EXISTS business_reservations_read ON public.business_reservations;
DROP POLICY IF EXISTS business_reservations_insert ON public.business_reservations;
DROP POLICY IF EXISTS business_reservations_update ON public.business_reservations;
DROP POLICY IF EXISTS business_reservations_delete ON public.business_reservations;
CREATE POLICY business_reservations_read ON public.business_reservations FOR SELECT USING (
  public.app_has_workspace_permission(workspace_id,'reservations.read')
  OR public.app_is_workspace_automation(workspace_id)
  OR public.app_can_access_customer_portal_reservation(workspace_id,channel,external_customer_id)
);
CREATE POLICY business_reservations_insert ON public.business_reservations FOR INSERT WITH CHECK (
  public.app_has_workspace_permission(workspace_id,'reservations.manage')
  OR public.app_is_workspace_automation(workspace_id)
);
CREATE POLICY business_reservations_update ON public.business_reservations FOR UPDATE
  USING (public.app_has_workspace_permission(workspace_id,'reservations.manage') OR public.app_is_workspace_automation(workspace_id))
  WITH CHECK (public.app_has_workspace_permission(workspace_id,'reservations.manage') OR public.app_is_workspace_automation(workspace_id));
CREATE POLICY business_reservations_delete ON public.business_reservations FOR DELETE USING (
  public.app_has_workspace_permission(workspace_id,'reservations.manage')
);

-- Public storefront requests: customer submission/read paths are preserved.
DROP POLICY IF EXISTS public_storefront_requests_read ON public.public_storefront_requests;
DROP POLICY IF EXISTS public_storefront_requests_insert ON public.public_storefront_requests;
DROP POLICY IF EXISTS public_storefront_requests_update ON public.public_storefront_requests;
DROP POLICY IF EXISTS public_storefront_requests_delete ON public.public_storefront_requests;
CREATE POLICY public_storefront_requests_read ON public.public_storefront_requests FOR SELECT USING (
  public.app_has_workspace_permission(workspace_id,'storefront_requests.read')
  OR public.app_is_workspace_automation(workspace_id)
  OR (customer_id IS NOT NULL AND public.app_can_access_customer(customer_id))
  OR (conversation_id IS NOT NULL AND public.app_can_access_conversation(conversation_id))
);
CREATE POLICY public_storefront_requests_insert ON public.public_storefront_requests FOR INSERT WITH CHECK (
  public.app_has_workspace_permission(workspace_id,'storefront_requests.manage')
  OR public.app_is_workspace_automation(workspace_id)
  OR public.app_can_submit_storefront_request(workspace_id,customer_id,conversation_id)
);
CREATE POLICY public_storefront_requests_update ON public.public_storefront_requests FOR UPDATE
  USING (public.app_has_workspace_permission(workspace_id,'storefront_requests.manage') OR public.app_is_workspace_automation(workspace_id))
  WITH CHECK (public.app_has_workspace_permission(workspace_id,'storefront_requests.manage') OR public.app_is_workspace_automation(workspace_id));
CREATE POLICY public_storefront_requests_delete ON public.public_storefront_requests FOR DELETE USING (
  public.app_has_workspace_permission(workspace_id,'storefront_requests.manage')
);
