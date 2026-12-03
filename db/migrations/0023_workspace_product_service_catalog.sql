-- 0023: workspace-owned product and service catalog for grounded AI answers.
-- Additive, tenant-scoped schema. Existing menu and bot data is untouched.

BEGIN;

CREATE TABLE IF NOT EXISTS workspace_catalog_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('product','service')),
  sku text,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 180),
  description text NOT NULL DEFAULT '',
  price_minor bigint CHECK (price_minor IS NULL OR price_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'IRR',
  stock_quantity bigint CHECK (stock_quantity IS NULL OR stock_quantity >= 0),
  availability_status text NOT NULL DEFAULT 'available'
    CHECK (availability_status IN ('available','unavailable','preorder','on_request')),
  public_url text,
  is_active boolean NOT NULL DEFAULT true,
  created_by text REFERENCES "user"(id) ON DELETE SET NULL,
  updated_by text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (public_url IS NULL OR public_url ~ '^https?://')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_catalog_sku_unique
  ON workspace_catalog_items(workspace_id, lower(sku))
  WHERE sku IS NOT NULL AND btrim(sku) <> '';

CREATE INDEX IF NOT EXISTS idx_workspace_catalog_active_type
  ON workspace_catalog_items(workspace_id, item_type, is_active, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_catalog_name_search
  ON workspace_catalog_items USING gin (to_tsvector('simple', name || ' ' || coalesce(sku,'')));

COMMIT;
