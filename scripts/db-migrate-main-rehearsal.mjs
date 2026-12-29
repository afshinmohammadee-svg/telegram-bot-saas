#!/usr/bin/env node
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE_PATH = resolve(ROOT, "db/schema/preview-baseline-2026-12-09.sql");
const REHEARSAL_DIR = resolve(ROOT, "db/production-rehearsal");
const MIGRATIONS_DIR = resolve(ROOT, "db/migrations");
const REQUIRED_TARGET = "production-rehearsal";
const REQUIRED_BRANCH_ID = "br-aged-sea-bhzgfpig";
const BASELINE_VERSION = "0001_preview_baseline";
const CUSTOM_FILES = [
  { version: "0002", name: "0002-legacy-workspace-backfill.sql", path: "0002-legacy-workspace-backfill.sql" },
  { version: "0003", name: "0003-legacy-crm-identity-backfill.sql", path: "0003-legacy-crm-identity-backfill.sql" }
];

const REQUIRED_TABLES = [
  "workspaces","workspace_members","workspace_subscriptions","channel_accounts",
  "channel_contacts","channel_conversations","channel_messages","business_reservations",
  "business_reservation_items","crm_leads","crm_customer_identities",
  "crm_followup_reminder_jobs","crm_followup_reminder_job_events",
  "crm_followup_reminder_settings","crm_followup_reminder_policy_counters",
  "public_bot_sessions","workspace_setup_progress"
];
const RLS_TABLES = [
  "workspaces","workspace_members","workspace_subscriptions","bots","licenses",
  "subscriptions","conversations","messages","bot_visitors","crm_leads",
  "crm_customer_identities","business_reservations","business_profiles",
  "channel_accounts","channel_contacts","channel_conversations","channel_messages",
  "business_reservation_items","public_bot_sessions"
];

const HELP = [
  "TelegramYar Main-schema migration rehearsal runner",
  "",
  "Commands:",
  "  status   Show migration ledger",
  "  verify   Verify the completed rehearsal schema, data mapping and RLS",
  "  apply    Apply reconciliation, migrations 0011-0045 and legacy backfills",
  "",
  "Safety:",
  "  This runner is permanently pinned to the isolated Neon rehearsal branch.",
  "  It refuses Main/Production and refuses any other branch ID.",
  "",
  "Required environment for status/verify/apply:",
  "  DB_TARGET=production-rehearsal",
  "  NEON_BRANCH_ID=br-aged-sea-bhzgfpig",
  "  DATABASE_URL=<telegram_saas_owner connection string>"
].join("\n");

function checksum(value) {
  return createHash("sha256").update(value).digest("hex");
}
function stripTransactionWrapper(sql) {
  return sql.replace(/^\s*BEGIN;\s*/i, "").replace(/\s*COMMIT;\s*$/i, "");
}
async function readChecksum(path) {
  return checksum(await readFile(path, "utf8"));
}
async function historyExists(client) {
  const result = await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present");
  return result.rows[0].present === true;
}
async function showStatus(client) {
  if (!(await historyExists(client))) {
    console.log("schema_migrations is not initialized.");
    return;
  }
  const result = await client.query(
    "SELECT version,name,checksum,applied_at,applied_by FROM public.schema_migrations ORDER BY version"
  );
  for (const row of result.rows) {
    console.log(row.version + " | " + row.name + " | " + row.applied_at.toISOString() + " | " + row.applied_by);
  }
  console.log("Total migration records: " + result.rowCount);
}
async function getRecordedChecksum(client, version) {
  if (!(await historyExists(client))) return null;
  const result = await client.query("SELECT checksum FROM public.schema_migrations WHERE version=$1", [version]);
  return result.rowCount ? String(result.rows[0].checksum).trim() : null;
}
async function applySqlFile(client, { version, name, sql, expectedChecksum, rehearsalGuard = false }) {
  const recorded = await getRecordedChecksum(client, version);
  if (recorded) {
    if (recorded !== expectedChecksum) throw new Error("Checksum mismatch for already-applied migration " + version + ".");
    console.log("Already applied: " + name);
    return false;
  }
  await client.query("BEGIN");
  try {
    if (rehearsalGuard) {
      await client.query("SELECT set_config('telegramyar.allow_main_reconciliation','true',true)");
    }
    await client.query(stripTransactionWrapper(sql));
    await client.query(
      "INSERT INTO public.schema_migrations(version,name,checksum) VALUES($1,$2,$3)",
      [version, name, expectedChecksum]
    );
    await client.query("COMMIT");
    console.log("Applied: " + name);
    return true;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw new Error("Migration " + name + " failed: " + (error?.message || String(error)));
  }
}
async function applyReconciliation(client, baselineChecksum) {
  const recorded = await getRecordedChecksum(client, BASELINE_VERSION);
  if (recorded) {
    if (recorded !== baselineChecksum) throw new Error("Recorded baseline checksum differs from the repository snapshot.");
    console.log("Legacy schema reconciliation already recorded.");
    return;
  }
  if (await historyExists(client)) {
    const anyHistory = await client.query("SELECT version FROM public.schema_migrations LIMIT 1");
    if (anyHistory.rowCount) throw new Error("Migration history exists without the verified baseline; refusing to infer history.");
  }
  const sql = await readFile(resolve(REHEARSAL_DIR, "0001-main-schema-reconciliation.sql"), "utf8");
  await client.query("BEGIN");
  try {
    await client.query("SELECT set_config('telegramyar.allow_main_reconciliation','true',true)");
    await client.query(stripTransactionWrapper(sql));
    await client.query(
      "INSERT INTO public.schema_migrations(version,name,checksum) VALUES($1,$2,$3)",
      [BASELINE_VERSION, "Preview schema baseline 2026-12-09", baselineChecksum]
    );
    await client.query("COMMIT");
    console.log("Applied and recorded the legacy schema reconciliation.");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw new Error("Legacy schema reconciliation failed: " + (error?.message || String(error)));
  }
}
async function applyFutureMigrations(client, baselineChecksum) {
  const recorded = await getRecordedChecksum(client, BASELINE_VERSION);
  if (!recorded || recorded !== baselineChecksum) {
    throw new Error("The verified baseline record is missing or has a different checksum.");
  }
  const names = (await readdir(MIGRATIONS_DIR))
    .filter(name => /^\d{4}_[a-z0-9_-]+\.sql$/i.test(name) && Number(name.slice(0,4)) >= 11)
    .sort();
  for (const name of names) {
    const sql = await readFile(resolve(MIGRATIONS_DIR, name), "utf8");
    await applySqlFile(client, {
      version: name.slice(0,4),
      name,
      sql,
      expectedChecksum: checksum(sql)
    });
  }
}
async function applyBackfills(client) {
  for (const file of CUSTOM_FILES) {
    const path = resolve(REHEARSAL_DIR, file.path);
    const sql = await readFile(path, "utf8");
    await applySqlFile(client, {
      version: file.version,
      name: file.name,
      sql,
      expectedChecksum: checksum(sql),
      rehearsalGuard: true
    });
  }
}
async function verify(client, baselineChecksum) {
  const baseline = await getRecordedChecksum(client, BASELINE_VERSION);
  if (!baseline || baseline !== baselineChecksum) throw new Error("Verified baseline record is missing or mismatched.");

  const names = (await readdir(MIGRATIONS_DIR))
    .filter(name => /^\d{4}_[a-z0-9_-]+\.sql$/i.test(name) && Number(name.slice(0,4)) >= 11)
    .sort();
  const missing = [];
  for (const name of names) {
    const version = name.slice(0,4);
    const recorded = await getRecordedChecksum(client, version);
    const actual = await readChecksum(resolve(MIGRATIONS_DIR, name));
    if (recorded !== actual) missing.push(name);
  }
  for (const file of CUSTOM_FILES) {
    const recorded = await getRecordedChecksum(client, file.version);
    const actual = await readChecksum(resolve(REHEARSAL_DIR, file.path));
    if (recorded !== actual) missing.push(file.name);
  }
  if (missing.length) throw new Error("Migration ledger is incomplete or has checksum mismatches: " + missing.join(", "));

  const tables = await client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'"
  );
  const tableSet = new Set(tables.rows.map(row => row.table_name));
  const missingTables = REQUIRED_TABLES.filter(name => !tableSet.has(name));
  if (missingTables.length) throw new Error("Required tables are missing: " + missingTables.join(", "));

  const rls = await client.query(
    "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity"
  );
  const rlsSet = new Set(rls.rows.map(row => row.relname));
  const missingRls = RLS_TABLES.filter(name => !rlsSet.has(name));
  if (missingRls.length) throw new Error("RLS is not enabled on required tenant tables: " + missingRls.join(", "));

  const invariants = await client.query(`
    SELECT
      (SELECT count(*) FROM public.bots WHERE workspace_id IS NULL) AS bots_without_workspace,
      (SELECT count(*) FROM public.licenses WHERE user_id IS NOT NULL AND workspace_id IS NULL) AS licenses_without_workspace,
      (SELECT count(*) FROM public.subscriptions WHERE user_id IS NOT NULL AND workspace_id IS NULL) AS subscriptions_without_workspace,
      (SELECT count(*) FROM public.workspaces w WHERE NOT EXISTS (
        SELECT 1 FROM public.workspace_members m WHERE m.workspace_id=w.id AND m.user_id=w.owner_user_id AND m.role='owner'
      )) AS workspaces_without_owner_membership,
      (SELECT count(*) FROM public.bot_visitors v JOIN public.bots b ON b.id=v.bot_id
        WHERE b.workspace_id IS NOT NULL AND v.is_bot=false AND NOT EXISTS (
          SELECT 1 FROM public.crm_leads l WHERE l.workspace_id=b.workspace_id AND l.visitor_id=v.id
        )) AS visitors_without_crm_lead
  `);
  const row = invariants.rows[0];
  const failures = Object.entries(row).filter(([,value]) => Number(value) !== 0);
  if (failures.length) throw new Error("Legacy data mapping invariants failed: " + failures.map(([key,value]) => key + "=" + value).join(", "));

  const role = await client.query("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='app_preview_runtime') AS present");
  if (!role.rows[0].present) throw new Error("app_preview_runtime role is missing.");
  const restricted = await client.query(`
    SELECT
      has_table_privilege('app_preview_runtime','public.schema_migrations','SELECT') AS ledger_read,
      has_table_privilege('app_preview_runtime','public.crm_followup_reminder_jobs','SELECT') AS jobs_read,
      has_table_privilege('app_preview_runtime','public.crm_followup_reminder_job_events','SELECT') AS events_read,
      has_table_privilege('app_preview_runtime','public.crm_followup_reminder_settings','SELECT') AS settings_read,
      has_table_privilege('app_preview_runtime','public.crm_followup_reminder_policy_counters','SELECT') AS counters_read
  `);
  if (Object.values(restricted.rows[0]).some(Boolean)) throw new Error("Runtime role has direct read access to a restricted internal table.");

  const summary = await client.query(`
    SELECT
      (SELECT count(*)::int FROM public.workspaces) AS workspaces,
      (SELECT count(*)::int FROM public.bots) AS bots,
      (SELECT count(*)::int FROM public.licenses) AS licenses,
      (SELECT count(*)::int FROM public.subscriptions) AS legacy_subscriptions,
      (SELECT count(*)::int FROM public.workspace_subscriptions) AS workspace_subscriptions,
      (SELECT count(*)::int FROM public.crm_leads) AS crm_leads,
      (SELECT count(*)::int FROM public.crm_customer_identities) AS crm_identities,
      (SELECT count(*)::int FROM public.schema_migrations) AS migration_records,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') AS public_tables,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity) AS rls_tables
  `);
  console.log("Rehearsal verification passed:");
  console.log(JSON.stringify({ ...summary.rows[0], migrations: names.length + CUSTOM_FILES.length + 1 }, null, 2));
}
async function main() {
  const command = process.argv[2] || "help";
  if (["help","--help","-h"].includes(command)) {
    console.log(HELP);
    return;
  }
  if (!["status","verify","apply"].includes(command)) throw new Error("Unknown command: " + command + "\n\n" + HELP);
  if (process.env.DB_TARGET !== REQUIRED_TARGET) throw new Error("Blocked: DB_TARGET must be production-rehearsal.");
  if (process.env.NEON_BRANCH_ID !== REQUIRED_BRANCH_ID) throw new Error("Blocked: NEON_BRANCH_ID must identify the approved isolated rehearsal branch.");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");

  const baselineSql = await readFile(BASELINE_PATH, "utf8");
  const baselineChecksum = checksum(baselineSql);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 10000 });
  const client = await pool.connect();
  let locked = false;
  try {
    const identity = await client.query("SELECT current_user AS user_name,current_database() AS database_name,current_setting('neon.branch_id',true) AS actual_branch_id");
    if (identity.rows[0].database_name !== "telegram_saas") throw new Error("Expected database telegram_saas.");
    if (identity.rows[0].user_name !== "telegram_saas_owner") throw new Error("Connect as telegram_saas_owner.");
    if (identity.rows[0].actual_branch_id !== REQUIRED_BRANCH_ID) throw new Error("Connected Neon branch ID does not match the isolated rehearsal branch.");
    await client.query("SET search_path TO pg_catalog, public");
    await client.query("SELECT pg_advisory_lock(hashtext('telegramyar_main_rehearsal_migrations'))");
    locked = true;

    if (command === "status") await showStatus(client);
    else if (command === "verify") await verify(client, baselineChecksum);
    else {
      await applyReconciliation(client, baselineChecksum);
      await applyFutureMigrations(client, baselineChecksum);
      await applyBackfills(client);
      await verify(client, baselineChecksum);
    }
  } finally {
    if (locked) {
      try { await client.query("SELECT pg_advisory_unlock(hashtext('telegramyar_main_rehearsal_migrations'))"); } catch {}
    }
    client.release();
    await pool.end();
  }
}
main().catch(error => {
  console.error(error?.stack || error?.message || String(error));
  process.exitCode = 1;
});
