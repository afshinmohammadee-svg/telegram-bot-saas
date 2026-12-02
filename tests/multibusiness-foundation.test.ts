import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../db/migrations/0013_multibusiness_billing_trial_foundation.sql", import.meta.url),
  "utf8",
);

test("multi-business foundation is additive and preserves legacy license tables", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS workspaces/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS workspace_members/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS business_profiles/i);
  assert.match(migration, /ALTER TABLE licenses\s+ADD COLUMN IF NOT EXISTS workspace_id/i);
  assert.match(migration, /ALTER TABLE subscriptions\s+ADD COLUMN IF NOT EXISTS workspace_id/i);
  assert.doesNotMatch(migration, /DROP TABLE\s+(?:IF EXISTS\s+)?(?:licenses|subscriptions|user|bots)/i);
});

test("trial eligibility is retained with a unique digest and fixed three-day duration", () => {
  assert.match(migration, /owner_eligibility_hash char\(64\) NOT NULL UNIQUE/i);
  assert.match(migration, /now\(\) \+ interval '3 days'/i);
  assert.match(migration, /workspace_id uuid REFERENCES workspaces\(id\) ON DELETE SET NULL/i);
  assert.match(migration, /owner_user_id text REFERENCES "user"\(id\) ON DELETE SET NULL/i);
});

test("trial events cannot be updated or deleted", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS trial_events/i);
  assert.match(migration, /BEFORE UPDATE OR DELETE ON trial_events/i);
  assert.match(migration, /append-only/i);
});

test("billing prices use integer minor units and explicit currency", () => {
  assert.match(migration, /amount_minor bigint NOT NULL CHECK \(amount_minor >= 0\)/i);
  assert.match(migration, /currency_code char\(3\) NOT NULL/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS plan_prices/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS addon_prices/i);
});

const authSource = await readFile(new URL("../src/lib/auth.ts", import.meta.url), "utf8");

test("authentication origin configuration is Cloudflare-only", () => {
  assert.doesNotMatch(authSource, /VERCEL/i);
  assert.match(authSource, /env\.BETTER_AUTH_URL/);
  assert.match(authSource, /env\.APP_URL/);
  assert.match(authSource, /trustedOrigins/);
});
