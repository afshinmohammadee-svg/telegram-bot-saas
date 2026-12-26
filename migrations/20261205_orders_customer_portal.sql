-- Order management and customer self-service portal for workspace customers.
CREATE TABLE IF NOT EXISTS public.business_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
 crm_lead_id uuid REFERENCES public.crm_leads(id) ON DELETE SET NULL,
 order_number text NOT NULL,
 customer_name text NOT NULL,
 customer_phone text NOT NULL DEFAULT '',
 channel text NOT NULL DEFAULT 'manual',
 items jsonb NOT NULL DEFAULT '[]'::jsonb,
 total_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK(total_amount>=0),
 currency char(3) NOT NULL DEFAULT 'IRR',
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','confirmed','processing','ready','completed','cancelled')),
 notes text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,order_number)
);
CREATE INDEX IF NOT EXISTS business_orders_workspace_status_idx ON public.business_orders(workspace_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS business_orders_lead_idx ON public.business_orders(crm_lead_id) WHERE crm_lead_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.customer_portal_access (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
 crm_lead_id uuid NOT NULL UNIQUE REFERENCES public.crm_leads(id) ON DELETE CASCADE,
 token_hash text NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_portal_access_workspace_idx ON public.customer_portal_access(workspace_id,expires_at) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS business_reservations_workspace_date_idx ON public.business_reservations(workspace_id,starts_at DESC);
