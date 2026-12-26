-- CRM customer profile, verified cross-channel identities, and append-only activity history.
ALTER TABLE public.crm_leads
  ADD COLUMN IF NOT EXISTS display_name_override text,
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS company_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_channel text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS source_label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS assigned_to_user_id text REFERENCES public."user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS next_action text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS merged_into_lead_id uuid REFERENCES public.crm_leads(id) ON DELETE SET NULL;

ALTER TABLE public.crm_leads DROP CONSTRAINT IF EXISTS crm_leads_source_check;
ALTER TABLE public.crm_leads
  ADD CONSTRAINT crm_leads_source_check CHECK (
    (num_nonnulls(contact_id,visitor_id)=1)
    OR (num_nonnulls(contact_id,visitor_id)=0 AND merged_into_lead_id IS NOT NULL)
  ),
  ADD CONSTRAINT crm_leads_not_merged_into_self CHECK (merged_into_lead_id IS NULL OR merged_into_lead_id<>id);

UPDATE public.crm_leads l
SET source_channel=COALESCE((SELECT c.channel FROM public.channel_contacts c WHERE c.id=l.contact_id),'telegram'),
    source_label=COALESCE((SELECT c.channel FROM public.channel_contacts c WHERE c.id=l.contact_id),'telegram')
WHERE l.source_channel='unknown';

CREATE TABLE IF NOT EXISTS public.crm_customer_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  crm_lead_id uuid NOT NULL REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  contact_id uuid REFERENCES public.channel_contacts(id) ON DELETE CASCADE,
  visitor_id uuid REFERENCES public.bot_visitors(id) ON DELETE CASCADE,
  channel text NOT NULL,
  external_customer_id text NOT NULL,
  verification_method text NOT NULL DEFAULT 'primary'
    CHECK (verification_method IN ('primary','customer_confirmed','owner_verified')),
  verification_evidence text NOT NULL DEFAULT '',
  verified_by_user_id text REFERENCES public."user"(id) ON DELETE SET NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_customer_identities_one_source CHECK (num_nonnulls(contact_id,visitor_id)=1)
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_customer_identities_contact_uidx
  ON public.crm_customer_identities(workspace_id,contact_id) WHERE contact_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS crm_customer_identities_visitor_uidx
  ON public.crm_customer_identities(workspace_id,visitor_id) WHERE visitor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_customer_identities_lead_idx
  ON public.crm_customer_identities(workspace_id,crm_lead_id,channel);

CREATE TABLE IF NOT EXISTS public.crm_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  crm_lead_id uuid NOT NULL REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  actor_user_id text REFERENCES public."user"(id) ON DELETE SET NULL,
  activity_type text NOT NULL CHECK (activity_type IN (
    'note','stage_changed','assigned','followup_changed','profile_updated',
    'identity_merged','order_created','order_status_changed',
    'reservation_created','reservation_status_changed'
  )),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_activities_lead_timeline_idx
  ON public.crm_activities(workspace_id,crm_lead_id,created_at DESC);

ALTER TABLE public.business_reservations
  ADD COLUMN IF NOT EXISTS crm_lead_id uuid REFERENCES public.crm_leads(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS business_reservations_crm_lead_idx
  ON public.business_reservations(workspace_id,crm_lead_id,starts_at DESC)
  WHERE crm_lead_id IS NOT NULL;

-- Seed one primary identity for every existing CRM record. No cross-channel
-- identity is inferred from names, usernames, or unverified contact details.
INSERT INTO public.crm_customer_identities(
  workspace_id,crm_lead_id,contact_id,visitor_id,channel,external_customer_id,verification_method,verification_evidence
)
SELECT l.workspace_id,l.id,c.id,NULL,c.channel,c.external_customer_id,'primary','شناسه اصلی ثبت‌شده در کانال'
FROM public.crm_leads l
JOIN public.channel_contacts c ON c.id=l.contact_id
WHERE l.merged_into_lead_id IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.crm_customer_identities(
  workspace_id,crm_lead_id,contact_id,visitor_id,channel,external_customer_id,verification_method,verification_evidence
)
SELECT l.workspace_id,l.id,NULL,v.id,'telegram',v.telegram_user_id::text,'primary','شناسه اصلی بازدیدکننده تلگرام'
FROM public.crm_leads l
JOIN public.bot_visitors v ON v.id=l.visitor_id
WHERE l.merged_into_lead_id IS NULL
ON CONFLICT DO NOTHING;

-- Connect historical orders only through an exact conversation relationship.
WITH matches AS (
  SELECT o.id AS order_id,min(l.id::text)::uuid AS lead_id,count(DISTINCT l.id)::int AS matches
  FROM public.business_orders o
  JOIN public.crm_customer_identities i ON i.workspace_id=o.workspace_id
  JOIN public.crm_leads l ON l.id=i.crm_lead_id AND l.workspace_id=o.workspace_id
  WHERE o.crm_lead_id IS NULL AND o.conversation_id IS NOT NULL
    AND (
      (i.contact_id IS NOT NULL AND EXISTS(
        SELECT 1 FROM public.channel_conversations cc
        WHERE cc.id=o.conversation_id AND cc.workspace_id=o.workspace_id AND cc.contact_id=i.contact_id
      ))
      OR
      (i.visitor_id IS NOT NULL AND EXISTS(
        SELECT 1 FROM public.conversations cv
        WHERE cv.id=o.conversation_id AND cv.visitor_id=i.visitor_id
      ))
    )
  GROUP BY o.id
)
UPDATE public.business_orders o SET crm_lead_id=m.lead_id
FROM matches m WHERE o.id=m.order_id AND m.matches=1;

-- Connect historical reservations only when channel + external identity match exactly
-- and resolve to one CRM profile. Phone/name matching is intentionally excluded.
WITH matches AS (
  SELECT r.id AS reservation_id,min(i.crm_lead_id::text)::uuid AS lead_id,count(DISTINCT i.crm_lead_id)::int AS matches
  FROM public.business_reservations r
  JOIN public.crm_customer_identities i
    ON i.workspace_id=r.workspace_id AND i.channel=r.channel
   AND i.external_customer_id=r.external_customer_id
  GROUP BY r.id
)
UPDATE public.business_reservations r SET crm_lead_id=m.lead_id
FROM matches m WHERE r.id=m.reservation_id AND r.crm_lead_id IS NULL AND m.matches=1;

-- Preserve legacy CRM notes in the timeline without removing the original field.
INSERT INTO public.crm_activities(workspace_id,crm_lead_id,activity_type,title,body,metadata)
SELECT workspace_id,id,'note','یادداشت قبلی پرونده',notes,jsonb_build_object('source','legacy_crm_notes')
FROM public.crm_leads
WHERE merged_into_lead_id IS NULL AND NULLIF(trim(notes),'') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.crm_activities a
    WHERE a.crm_lead_id=crm_leads.id AND a.activity_type='note'
      AND a.metadata->>'source'='legacy_crm_notes'
  );

ALTER TABLE public.crm_customer_identities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_customer_identities_read ON public.crm_customer_identities;
DROP POLICY IF EXISTS crm_customer_identities_insert ON public.crm_customer_identities;
DROP POLICY IF EXISTS crm_customer_identities_update ON public.crm_customer_identities;
DROP POLICY IF EXISTS crm_customer_identities_delete ON public.crm_customer_identities;
CREATE POLICY crm_customer_identities_read ON public.crm_customer_identities FOR SELECT USING (
  public.app_has_workspace_permission(workspace_id,'crm.read')
  OR public.app_is_workspace_automation(workspace_id)
);
CREATE POLICY crm_customer_identities_insert ON public.crm_customer_identities FOR INSERT WITH CHECK (
  public.app_has_workspace_permission(workspace_id,'crm.write')
  OR public.app_is_workspace_automation(workspace_id)
);
CREATE POLICY crm_customer_identities_update ON public.crm_customer_identities FOR UPDATE
  USING (public.app_has_workspace_permission(workspace_id,'crm.write'))
  WITH CHECK (public.app_has_workspace_permission(workspace_id,'crm.write'));
CREATE POLICY crm_customer_identities_delete ON public.crm_customer_identities FOR DELETE USING (
  public.app_has_workspace_permission(workspace_id,'crm.write')
);

ALTER TABLE public.crm_activities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_activities_read ON public.crm_activities;
DROP POLICY IF EXISTS crm_activities_insert ON public.crm_activities;
CREATE POLICY crm_activities_read ON public.crm_activities FOR SELECT USING (
  public.app_has_workspace_permission(workspace_id,'crm.read')
  OR public.app_is_workspace_automation(workspace_id)
);
CREATE POLICY crm_activities_insert ON public.crm_activities FOR INSERT WITH CHECK (
  public.app_has_workspace_permission(workspace_id,'crm.write')
  OR public.app_is_workspace_automation(workspace_id)
);

GRANT SELECT,INSERT,UPDATE,DELETE ON public.crm_customer_identities TO app_preview_runtime;
GRANT SELECT,INSERT ON public.crm_activities TO app_preview_runtime;
