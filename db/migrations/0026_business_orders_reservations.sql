-- 0026: workspace-scoped order and reservation records used by the manager bot.
CREATE TABLE IF NOT EXISTS public.business_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  crm_lead_id uuid REFERENCES public.crm_leads(id) ON DELETE SET NULL,
  order_number text NOT NULL,
  customer_name text NOT NULL,
  customer_phone text NOT NULL DEFAULT '',
  channel text NOT NULL DEFAULT 'manual',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_amount numeric NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  currency character(3) NOT NULL DEFAULT 'IRR',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','confirmed','processing','ready','completed','cancelled')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, order_number)
);
CREATE INDEX IF NOT EXISTS business_orders_workspace_status_idx
  ON public.business_orders(workspace_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS business_orders_lead_idx
  ON public.business_orders(crm_lead_id) WHERE crm_lead_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.business_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  channel_account_id uuid REFERENCES public.channel_accounts(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.channel_conversations(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('telegram','instagram','bale','rubika','web')),
  external_customer_id text,
  customer_name text NOT NULL DEFAULT '',
  customer_phone text NOT NULL DEFAULT '',
  service_id text NOT NULL,
  service_name text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed','cancelled','completed')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS business_reservations_workspace_date_idx
  ON public.business_reservations(workspace_id,starts_at DESC);
CREATE INDEX IF NOT EXISTS business_reservations_workspace_time_idx
  ON public.business_reservations(workspace_id,starts_at,ends_at)
  WHERE status IN ('requested','confirmed');
CREATE INDEX IF NOT EXISTS business_reservations_conversation_idx
  ON public.business_reservations(conversation_id,created_at DESC);
