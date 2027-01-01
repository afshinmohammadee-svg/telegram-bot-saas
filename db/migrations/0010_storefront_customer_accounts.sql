CREATE TABLE IF NOT EXISTS public.public_storefront_customers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
 customer_name text NOT NULL,
 phone text NOT NULL,
 phone_verified_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id, phone)
);
CREATE INDEX IF NOT EXISTS public_storefront_customers_workspace_idx ON public.public_storefront_customers(workspace_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.public_storefront_customer_otps (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
 customer_name text NOT NULL,
 phone text NOT NULL,
 code_hash text NOT NULL,
 expires_at timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0,
 consumed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS public_storefront_customer_otps_lookup_idx ON public.public_storefront_customer_otps(workspace_id, phone, created_at DESC);
CREATE TABLE IF NOT EXISTS public.public_storefront_customer_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL REFERENCES public.public_storefront_customers(id) ON DELETE CASCADE,
 token_hash text NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS public_storefront_customer_sessions_customer_idx ON public.public_storefront_customer_sessions(customer_id, expires_at DESC);
ALTER TABLE public.business_orders ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.public_storefront_customers(id) ON DELETE SET NULL;
ALTER TABLE public.public_storefront_requests ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.public_storefront_customers(id) ON DELETE SET NULL;
