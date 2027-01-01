CREATE OR REPLACE FUNCTION public.app_get_booking_conflicts(
  target_workspace_id uuid,
  target_service_id text,
  range_start timestamptz,
  range_end timestamptz
)
RETURNS TABLE(service_id text, starts_at timestamptz, ends_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT r.service_id, r.starts_at, r.ends_at
  FROM public.business_reservations r
  WHERE r.workspace_id = target_workspace_id
    AND r.service_id = target_service_id
    AND r.status IN ('requested', 'confirmed')
    AND r.starts_at < range_end
    AND r.ends_at > range_start
    AND public.app_can_access_workspace(target_workspace_id)
$$;

REVOKE ALL ON FUNCTION public.app_get_booking_conflicts(uuid, text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_get_booking_conflicts(uuid, text, timestamptz, timestamptz) TO app_preview_runtime;

DROP POLICY IF EXISTS business_reservations_read ON public.business_reservations;
CREATE POLICY business_reservations_read ON public.business_reservations FOR SELECT USING (
  public.app_can_access_workspace_private(workspace_id)
  OR public.app_can_access_customer_portal_reservation(workspace_id, channel, external_customer_id)
  OR (
    channel = 'web'
    AND (
      public.app_can_submit_storefront_request(workspace_id, NULL::uuid, conversation_id)
      OR EXISTS (
        SELECT 1
        FROM public.public_storefront_customers c
        WHERE c.workspace_id = business_reservations.workspace_id
          AND c.phone = business_reservations.customer_phone
          AND public.app_can_access_customer(c.id)
      )
    )
  )
);

DROP POLICY IF EXISTS business_reservations_insert ON public.business_reservations;
CREATE POLICY business_reservations_insert ON public.business_reservations FOR INSERT WITH CHECK (
  public.app_can_operate_workspace(workspace_id)
  OR (
    conversation_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.channel_conversations cc
      WHERE cc.id = business_reservations.conversation_id
        AND cc.workspace_id = business_reservations.workspace_id
        AND public.app_can_operate_conversation(cc.id)
    )
  )
  OR (
    channel = 'web'
    AND public.app_can_public_storefront_workspace(workspace_id)
    AND (
      public.app_can_submit_storefront_request(workspace_id, NULL::uuid, conversation_id)
      OR EXISTS (
        SELECT 1
        FROM public.public_storefront_customers c
        WHERE c.workspace_id = business_reservations.workspace_id
          AND c.phone = business_reservations.customer_phone
          AND public.app_can_access_customer(c.id)
      )
    )
  )
);
