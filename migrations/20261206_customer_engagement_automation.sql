-- Customer engagement, consent-aware follow-ups, operator inbox and automation rules.
ALTER TABLE public.crm_leads
  ADD COLUMN IF NOT EXISTS marketing_consent boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS marketing_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS marketing_consent_source text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS marketing_consent_revoked_at timestamptz;

ALTER TABLE public.channel_conversations
  ADD COLUMN IF NOT EXISTS assigned_operator_id text;

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS assigned_operator_id text;

CREATE INDEX IF NOT EXISTS channel_conversations_assignee_idx
  ON public.channel_conversations(workspace_id, assigned_operator_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS public.customer_portal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  crm_lead_id uuid NOT NULL REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  request_type text NOT NULL CHECK (request_type IN ('cancel_order','change_order','cancel_reservation','change_reservation')),
  target_order_id uuid REFERENCES public.business_orders(id) ON DELETE SET NULL,
  target_reservation_id uuid REFERENCES public.business_reservations(id) ON DELETE SET NULL,
  requested_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  customer_note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  resolution_note text NOT NULL DEFAULT '',
  resolved_by text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_portal_requests_workspace_idx
  ON public.customer_portal_requests(workspace_id,status,created_at DESC);

CREATE TABLE IF NOT EXISTS public.followup_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  crm_lead_id uuid NOT NULL REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id) ON DELETE CASCADE,
  external_customer_id text NOT NULL,
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 4000),
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','cancelled','failed')),
  sent_at timestamptz,
  failure_reason text NOT NULL DEFAULT '',
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.followup_jobs DROP CONSTRAINT IF EXISTS followup_jobs_status_check;
ALTER TABLE public.followup_jobs ADD CONSTRAINT followup_jobs_status_check CHECK (status IN ('pending','processing','sent','cancelled','failed'));
CREATE INDEX IF NOT EXISTS followup_jobs_due_idx ON public.followup_jobs(scheduled_at)
  WHERE status='pending';

CREATE TABLE IF NOT EXISTS public.automation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  trigger_event text NOT NULL,
  conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
  actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(name) BETWEEN 2 AND 120)
);
CREATE INDEX IF NOT EXISTS automation_rules_workspace_idx ON public.automation_rules(workspace_id,enabled,updated_at DESC);

CREATE TABLE IF NOT EXISTS public.automation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  rule_id uuid REFERENCES public.automation_rules(id) ON DELETE SET NULL,
  trigger_event text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','skipped','failed')),
  trigger_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS automation_runs_workspace_idx ON public.automation_runs(workspace_id,created_at DESC);
