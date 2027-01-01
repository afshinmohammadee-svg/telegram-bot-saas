ALTER TABLE public.crm_leads ALTER COLUMN contact_id DROP NOT NULL;
ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS visitor_id uuid REFERENCES public.bot_visitors(id) ON DELETE CASCADE;
ALTER TABLE public.crm_leads DROP CONSTRAINT IF EXISTS crm_leads_source_check;
ALTER TABLE public.crm_leads ADD CONSTRAINT crm_leads_source_check CHECK ((contact_id IS NOT NULL)::int + (visitor_id IS NOT NULL)::int = 1);
CREATE UNIQUE INDEX IF NOT EXISTS crm_leads_visitor_id_uidx ON public.crm_leads(visitor_id) WHERE visitor_id IS NOT NULL;
