-- Add verified public-storefront customers as CRM identities and connect public requests.
ALTER TABLE public.crm_leads
  ADD COLUMN IF NOT EXISTS storefront_customer_id uuid REFERENCES public.public_storefront_customers(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS crm_leads_storefront_customer_uidx
  ON public.crm_leads(storefront_customer_id) WHERE storefront_customer_id IS NOT NULL;
ALTER TABLE public.crm_leads DROP CONSTRAINT IF EXISTS crm_leads_source_check;
ALTER TABLE public.crm_leads
  ADD CONSTRAINT crm_leads_source_check CHECK (
    num_nonnulls(contact_id,visitor_id,storefront_customer_id)=1
    OR (num_nonnulls(contact_id,visitor_id,storefront_customer_id)=0 AND merged_into_lead_id IS NOT NULL)
  );

ALTER TABLE public.crm_customer_identities
  ADD COLUMN IF NOT EXISTS storefront_customer_id uuid REFERENCES public.public_storefront_customers(id) ON DELETE CASCADE;
ALTER TABLE public.crm_customer_identities DROP CONSTRAINT IF EXISTS crm_customer_identities_one_source;
ALTER TABLE public.crm_customer_identities
  ADD CONSTRAINT crm_customer_identities_one_source CHECK (num_nonnulls(contact_id,visitor_id,storefront_customer_id)=1);
CREATE UNIQUE INDEX IF NOT EXISTS crm_customer_identities_storefront_customer_uidx
  ON public.crm_customer_identities(workspace_id,storefront_customer_id) WHERE storefront_customer_id IS NOT NULL;

ALTER TABLE public.public_storefront_requests
  ADD COLUMN IF NOT EXISTS crm_lead_id uuid REFERENCES public.crm_leads(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS public_storefront_requests_crm_lead_idx
  ON public.public_storefront_requests(workspace_id,crm_lead_id,created_at DESC)
  WHERE crm_lead_id IS NOT NULL;

-- Only verified storefront customer accounts become CRM profiles. A matching phone
-- alone never merges this profile with a channel identity.
INSERT INTO public.crm_leads(workspace_id,storefront_customer_id,display_name_override,phone,source_channel,source_label)
SELECT c.workspace_id,c.id,c.customer_name,c.phone,'web','وب‌سایت · شماره تأییدشده'
FROM public.public_storefront_customers c
WHERE c.phone_verified_at IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.crm_customer_identities(
  workspace_id,crm_lead_id,storefront_customer_id,channel,external_customer_id,
  verification_method,verification_evidence,verified_at
)
SELECT l.workspace_id,l.id,c.id,'web',c.id::text,'customer_confirmed',
  'شماره موبایل حساب مشتری با کد پیامکی تأیید شده است.',c.phone_verified_at
FROM public.crm_leads l
JOIN public.public_storefront_customers c ON c.id=l.storefront_customer_id
ON CONFLICT DO NOTHING;

-- Existing sales and appointments attached to a verified storefront customer are
-- linked to that customer's CRM profile. No name or unverified-phone matching.
UPDATE public.business_orders o SET crm_lead_id=l.id
FROM public.crm_leads l
WHERE o.crm_lead_id IS NULL AND o.workspace_id=l.workspace_id
  AND o.customer_id=l.storefront_customer_id AND l.merged_into_lead_id IS NULL;

UPDATE public.business_reservations r SET crm_lead_id=l.id
FROM public.crm_leads l
WHERE r.crm_lead_id IS NULL AND r.workspace_id=l.workspace_id
  AND r.customer_id=l.storefront_customer_id AND l.merged_into_lead_id IS NULL;

UPDATE public.public_storefront_requests r SET crm_lead_id=l.id
FROM public.crm_leads l
WHERE r.crm_lead_id IS NULL AND r.workspace_id=l.workspace_id
  AND r.customer_id=l.storefront_customer_id AND l.merged_into_lead_id IS NULL;

-- Requests arriving from a connected messaging conversation can be linked by its
-- exact channel conversation identity, provided the mapping is unambiguous.
WITH matches AS (
  SELECT r.id AS request_id,min(i.crm_lead_id::text)::uuid AS lead_id,count(DISTINCT i.crm_lead_id)::int AS matches
  FROM public.public_storefront_requests r
  JOIN public.crm_customer_identities i ON i.workspace_id=r.workspace_id
  JOIN public.channel_conversations cc ON cc.id=r.conversation_id AND cc.workspace_id=r.workspace_id
    AND cc.contact_id=i.contact_id
  WHERE r.crm_lead_id IS NULL AND i.contact_id IS NOT NULL
  GROUP BY r.id
)
UPDATE public.public_storefront_requests r SET crm_lead_id=m.lead_id
FROM matches m WHERE r.id=m.request_id AND m.matches=1;
