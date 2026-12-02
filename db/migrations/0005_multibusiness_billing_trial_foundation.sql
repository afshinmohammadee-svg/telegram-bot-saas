-- 0005: multi-business tenancy, profile catalog, workspace billing, and trial ledger.
-- Additive foundation only. Existing users, bots, subscriptions, and licenses are preserved.
-- Apply only to the dedicated Preview database after review; never run against Production as part of this change.

CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  slug text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'archived')),
  locale text NOT NULL DEFAULT 'fa-IR',
  timezone text NOT NULL DEFAULT 'Asia/Tehran',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workspaces_owner_created
  ON workspaces(owner_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  role text NOT NULL DEFAULT 'owner'
    CHECK (role IN ('owner', 'admin', 'operator', 'viewer')),
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  invited_by text REFERENCES "user"(id) ON DELETE SET NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_members_user
  ON workspace_members(user_id, created_at DESC);

-- A workspace may support more than one profile; each profile can later have
-- its own configuration and workflow while sharing the common platform core.
CREATE TABLE IF NOT EXISTS business_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  profile_type text NOT NULL CHECK (profile_type IN ('insurance', 'services', 'products')),
  display_name text,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, profile_type),
  UNIQUE (id, workspace_id)
);

CREATE INDEX IF NOT EXISTS idx_business_profiles_workspace_active
  ON business_profiles(workspace_id, is_active);

-- Keep the existing user-scoped license model working during the compatibility
-- period. New workspace-issued licenses can populate workspace_id.
ALTER TABLE licenses
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_licenses_workspace_status
  ON licenses(workspace_id, status, expires_at DESC)
  WHERE workspace_id IS NOT NULL;

ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_workspace_unique
  ON subscriptions(workspace_id)
  WHERE workspace_id IS NOT NULL;

-- Commercial catalog. Prices are immutable snapshots in minor currency units.
CREATE TABLE IF NOT EXISTS plan_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES license_plans(id) ON DELETE RESTRICT,
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'quarterly', 'yearly', 'one_time')),
  currency_code char(3) NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  is_active boolean NOT NULL DEFAULT true,
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_until IS NULL OR effective_until > effective_from)
);

CREATE INDEX IF NOT EXISTS idx_plan_prices_lookup
  ON plan_prices(plan_id, billing_interval, currency_code, is_active);

CREATE TABLE IF NOT EXISTS plan_profile_eligibility (
  plan_id uuid NOT NULL REFERENCES license_plans(id) ON DELETE CASCADE,
  profile_type text NOT NULL CHECK (profile_type IN ('insurance', 'services', 'products')),
  PRIMARY KEY (plan_id, profile_type)
);

CREATE TABLE IF NOT EXISTS plan_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES license_plans(id) ON DELETE CASCADE,
  entitlement_key text NOT NULL CHECK (length(btrim(entitlement_key)) BETWEEN 1 AND 100),
  quantity_limit bigint CHECK (quantity_limit IS NULL OR quantity_limit >= 0),
  enabled boolean NOT NULL DEFAULT true,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_id, entitlement_key)
);

CREATE TABLE IF NOT EXISTS addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  entitlement_key text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS addon_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  addon_id uuid NOT NULL REFERENCES addons(id) ON DELETE RESTRICT,
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'quarterly', 'yearly', 'one_time')),
  currency_code char(3) NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  is_active boolean NOT NULL DEFAULT true,
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_until IS NULL OR effective_until > effective_from)
);

CREATE INDEX IF NOT EXISTS idx_addon_prices_lookup
  ON addon_prices(addon_id, billing_interval, currency_code, is_active);

CREATE TABLE IF NOT EXISTS workspace_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES license_plans(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('trialing', 'pending', 'active', 'past_due', 'suspended', 'cancelled', 'expired')),
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'quarterly', 'yearly', 'one_time', 'trial')),
  currency_code char(3),
  amount_minor bigint CHECK (amount_minor IS NULL OR amount_minor >= 0),
  price_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  entitlement_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  starts_at timestamptz,
  current_period_starts_at timestamptz,
  current_period_ends_at timestamptz,
  trial_claim_id uuid,
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (current_period_ends_at IS NULL OR current_period_starts_at IS NULL OR current_period_ends_at > current_period_starts_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_subscriptions_one_current
  ON workspace_subscriptions(workspace_id)
  WHERE status IN ('trialing', 'pending', 'active', 'past_due', 'suspended');

CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_status_period
  ON workspace_subscriptions(status, current_period_ends_at);

CREATE TABLE IF NOT EXISTS workspace_addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  addon_id uuid NOT NULL REFERENCES addons(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'cancelled', 'expired')),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'quarterly', 'yearly', 'one_time')),
  currency_code char(3) NOT NULL,
  unit_amount_minor bigint NOT NULL CHECK (unit_amount_minor >= 0),
  price_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_workspace_addons_active
  ON workspace_addons(workspace_id, status, ends_at);

-- Trial eligibility is retained independently from account/workspace deletion.
-- Store a keyed digest only; never store raw email, phone, or the HMAC secret here.
CREATE TABLE IF NOT EXISTS trial_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_eligibility_hash char(64) NOT NULL UNIQUE
    CHECK (owner_eligibility_hash ~ '^[a-f0-9]{64}$'),
  workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL,
  owner_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  profile_types text[] NOT NULL
    CHECK (cardinality(profile_types) > 0 AND profile_types <@ ARRAY['insurance','services','products']::text[]),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'converted', 'revoked', 'exception_granted')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL DEFAULT (now() + interval '3 days'),
  ended_at timestamptz,
  entitlement_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  exception_reason text,
  exception_granted_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > started_at),
  CHECK (exception_granted_by IS NULL OR length(btrim(coalesce(exception_reason, ''))) > 0)
);

CREATE INDEX IF NOT EXISTS idx_trial_claims_workspace_status
  ON trial_claims(workspace_id, status, ends_at DESC);

CREATE INDEX IF NOT EXISTS idx_trial_claims_owner_user
  ON trial_claims(owner_user_id, created_at DESC)
  WHERE owner_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS trial_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trial_claim_id uuid NOT NULL REFERENCES trial_claims(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN (
    'started', 'completed', 'converted', 'expired', 'revoked',
    'exception_granted', 'exception_denied'
  )),
  actor_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trial_events_claim_time
  ON trial_events(trial_claim_id, occurred_at DESC);

-- Link a subscription to its trial after both tables exist.
ALTER TABLE workspace_subscriptions
  ADD CONSTRAINT workspace_subscriptions_trial_claim_fk
  FOREIGN KEY (trial_claim_id) REFERENCES trial_claims(id) ON DELETE SET NULL;

-- Usage accounting is workspace-scoped and period-scoped; aggregation can be
-- materialized later without making frontend counters authoritative.
CREATE TABLE IF NOT EXISTS workspace_usage_counters (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  entitlement_key text NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  used_quantity bigint NOT NULL DEFAULT 0 CHECK (used_quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, entitlement_key, period_start),
  CHECK (period_end > period_start)
);

CREATE INDEX IF NOT EXISTS idx_workspace_usage_period
  ON workspace_usage_counters(workspace_id, period_end);

-- Trial event history is append-only. Corrections are represented by a new event.
CREATE OR REPLACE FUNCTION prevent_trial_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'trial_events is append-only; insert a corrective event instead';
END;
$$;

DROP TRIGGER IF EXISTS trial_events_no_update ON trial_events;
CREATE TRIGGER trial_events_no_update
  BEFORE UPDATE OR DELETE ON trial_events
  FOR EACH ROW EXECUTE FUNCTION prevent_trial_event_mutation();
