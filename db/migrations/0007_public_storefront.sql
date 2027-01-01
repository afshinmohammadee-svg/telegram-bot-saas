CREATE TABLE IF NOT EXISTS public.public_storefront_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  request_number text NOT NULL UNIQUE,
  request_type text NOT NULL CHECK (request_type IN ('order','appointment','property_visit','inquiry')),
  item_id text,
  item_name text NOT NULL,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  customer_note text NOT NULL DEFAULT '',
  preferred_at timestamptz,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','confirmed','cancelled','completed')),
  source text NOT NULL DEFAULT 'web',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS public_storefront_requests_workspace_created_idx
  ON public.public_storefront_requests(workspace_id, created_at DESC);
