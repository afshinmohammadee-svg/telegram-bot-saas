-- 0024: workspace-scoped, source-attributed competitor price observations.
-- This migration stores only manually verified or explicitly approved-feed observations.
-- It does not crawl websites, alter catalog prices, or delete historical records.

CREATE TABLE IF NOT EXISTS workspace_competitor_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_name text NOT NULL CHECK (char_length(source_name) BETWEEN 1 AND 120),
  domain text NOT NULL CHECK (char_length(domain) BETWEEN 1 AND 253),
  base_url text NOT NULL CHECK (base_url ~ '^https://'),
  access_method text NOT NULL DEFAULT 'manual' CHECK (access_method IN ('manual','approved_feed','api')),
  terms_confirmed_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
);

CREATE TABLE IF NOT EXISTS workspace_competitor_price_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  catalog_item_id uuid NOT NULL REFERENCES workspace_catalog_items(id) ON DELETE RESTRICT,
  source_id uuid NOT NULL REFERENCES workspace_competitor_sources(id) ON DELETE RESTRICT,
  external_product_name text NOT NULL CHECK (char_length(external_product_name) BETWEEN 1 AND 180),
  external_product_url text NOT NULL CHECK (external_product_url ~ '^https://'),
  variant_label text NOT NULL DEFAULT '' CHECK (char_length(variant_label) <= 180),
  price_minor bigint NOT NULL CHECK (price_minor >= 0),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  match_confidence numeric(4,3) NOT NULL CHECK (match_confidence BETWEEN 0 AND 1),
  observed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > observed_at),
  CHECK (expires_at <= observed_at + interval '30 days')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_competitor_sources_workspace_domain_unique ON workspace_competitor_sources(workspace_id,lower(domain));

CREATE INDEX IF NOT EXISTS idx_competitor_sources_workspace_status
  ON workspace_competitor_sources(workspace_id,status);

CREATE INDEX IF NOT EXISTS idx_competitor_observations_workspace_item_fresh
  ON workspace_competitor_price_observations(workspace_id,catalog_item_id,expires_at DESC)
  WHERE status='active';

CREATE INDEX IF NOT EXISTS idx_competitor_observations_source
  ON workspace_competitor_price_observations(source_id,observed_at DESC);
