ALTER TABLE public.business_reservation_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS business_reservation_items_read ON public.business_reservation_items;
CREATE POLICY business_reservation_items_read
  ON public.business_reservation_items FOR SELECT
  USING (
    public.app_can_access_workspace_private(workspace_id)
    OR EXISTS (
      SELECT 1
      FROM public.business_reservations r
      WHERE r.id=business_reservation_items.reservation_id
        AND (
          public.app_can_access_customer_portal_reservation(r.workspace_id,r.channel,r.external_customer_id)
          OR (
            r.channel='web'
            AND (
              public.app_can_submit_storefront_request(r.workspace_id,NULL::uuid,r.conversation_id)
              OR EXISTS (
                SELECT 1
                FROM public.public_storefront_customers c
                WHERE c.workspace_id=r.workspace_id
                  AND c.phone=r.customer_phone
                  AND public.app_can_access_customer(c.id)
              )
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS business_reservation_items_insert ON public.business_reservation_items;
CREATE POLICY business_reservation_items_insert
  ON public.business_reservation_items FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.business_reservations r
      WHERE r.id=business_reservation_items.reservation_id
        AND r.workspace_id=business_reservation_items.workspace_id
        AND (
          public.app_can_operate_workspace(r.workspace_id)
          OR (
            r.channel='web'
            AND public.app_can_public_storefront_workspace(r.workspace_id)
            AND (
              public.app_can_submit_storefront_request(r.workspace_id,NULL::uuid,r.conversation_id)
              OR EXISTS (
                SELECT 1
                FROM public.public_storefront_customers c
                WHERE c.workspace_id=r.workspace_id
                  AND c.phone=r.customer_phone
                  AND public.app_can_access_customer(c.id)
              )
            )
          )
        )
    )
  );

REVOKE ALL ON TABLE public.business_reservation_items FROM PUBLIC, app_preview_runtime;
GRANT SELECT, INSERT ON TABLE public.business_reservation_items TO app_preview_runtime;
