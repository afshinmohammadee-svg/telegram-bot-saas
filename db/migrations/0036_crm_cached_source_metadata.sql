-- Cache source display metadata on CRM records so operators do not need
-- repeated RLS-protected joins into channel-private tables for every profile.
ALTER TABLE public.crm_leads
  ADD COLUMN IF NOT EXISTS source_display_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_username text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_last_seen_at timestamptz;

ALTER TABLE public.crm_customer_identities
  ADD COLUMN IF NOT EXISTS source_display_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_username text NOT NULL DEFAULT '';

UPDATE public.crm_leads l SET
  source_display_name=COALESCE(
    NULLIF((SELECT c.display_name FROM public.channel_contacts c WHERE c.id=l.contact_id),''),
    NULLIF((SELECT trim(concat_ws(' ',v.first_name,v.last_name)) FROM public.bot_visitors v WHERE v.id=l.visitor_id),''),
    NULLIF((SELECT v.username FROM public.bot_visitors v WHERE v.id=l.visitor_id),''),
    NULLIF((SELECT sc.customer_name FROM public.public_storefront_customers sc WHERE sc.id=l.storefront_customer_id),''),
    'مشتری'
  ),
  source_username=COALESCE(
    (SELECT c.username FROM public.channel_contacts c WHERE c.id=l.contact_id),
    (SELECT v.username FROM public.bot_visitors v WHERE v.id=l.visitor_id),
    ''
  ),
  source_last_seen_at=COALESCE(
    (SELECT c.last_seen_at FROM public.channel_contacts c WHERE c.id=l.contact_id),
    (SELECT v.last_seen_at FROM public.bot_visitors v WHERE v.id=l.visitor_id),
    (SELECT sc.updated_at FROM public.public_storefront_customers sc WHERE sc.id=l.storefront_customer_id)
  )
WHERE l.merged_into_lead_id IS NULL;

UPDATE public.crm_customer_identities i SET
  source_display_name=COALESCE(
    NULLIF((SELECT c.display_name FROM public.channel_contacts c WHERE c.id=i.contact_id),''),
    NULLIF((SELECT trim(concat_ws(' ',v.first_name,v.last_name)) FROM public.bot_visitors v WHERE v.id=i.visitor_id),''),
    NULLIF((SELECT v.username FROM public.bot_visitors v WHERE v.id=i.visitor_id),''),
    NULLIF((SELECT sc.customer_name FROM public.public_storefront_customers sc WHERE sc.id=i.storefront_customer_id),''),
    'شناسه کانال'
  ),
  source_username=COALESCE(
    (SELECT c.username FROM public.channel_contacts c WHERE c.id=i.contact_id),
    (SELECT v.username FROM public.bot_visitors v WHERE v.id=i.visitor_id),
    ''
  );
