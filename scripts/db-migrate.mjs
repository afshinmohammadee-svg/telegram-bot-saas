#!/usr/bin/env node
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE_PATH = resolve(ROOT, "db/schema/preview-baseline-2026-12-09.sql");
const MIGRATIONS_DIR = resolve(ROOT, "db/migrations");
const BASELINE_VERSION = "0001_preview_baseline";
const EXPECTED = {
  tables: "71", tables_hash: "0819c5296edfef0178eefba005e72f79",
  columns: "698", columns_hash: "130bbc1ec2e13c7c5f7ec008e8b41471",
  constraints: "354", constraints_hash: "4318d857d9c0565c826d1efa828d9ddf",
  indexes: "198", indexes_hash: "5303bfb6a4f7849ffe979552152ff174",
  functions: "2", functions_hash: "f556e231c8af863898d586d01644b06f",
  triggers: "1", triggers_hash: "bbb85c3df2376435ec2b415608ea8ae0",
  sequences: "2", sequences_hash: "a4c46a2e6d910aa9320d1f758dffa685",
  types: "2", types_hash: "a71ea73d13a1c2b4ae3d01e06d2a7b21",
  extensions: "1", extensions_hash: "680777262e22acc51ec28c7f08f93050"
};

const SIGNATURE_SQL = [
  "WITH",
  "tables AS (SELECT count(*)::text n, md5(string_agg(c.relname||':'||pg_get_userbyid(c.relowner)||':'||c.relrowsecurity::text,'|' ORDER BY c.relname)) h FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname<>'schema_migrations'),",
  "columns AS (SELECT count(*)::text n, md5(string_agg(c.relname||':'||a.attnum::text||':'||a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||coalesce(pg_get_expr(ad.adbin,ad.adrelid),'')||':'||a.attidentity::text||':'||a.attgenerated::text,'|' ORDER BY c.relname,a.attnum)) h FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid LEFT JOIN pg_attrdef ad ON ad.adrelid=c.oid AND ad.adnum=a.attnum WHERE n.nspname='public' AND c.relkind='r' AND c.relname<>'schema_migrations' AND a.attnum>0 AND NOT a.attisdropped),",
  "constraints AS (SELECT count(*)::text n,md5(string_agg(cl.relname||':'||con.conname||':'||con.contype::text||':'||pg_get_constraintdef(con.oid),'|' ORDER BY cl.relname,con.conname)) h FROM pg_constraint con JOIN pg_class cl ON cl.oid=con.conrelid JOIN pg_namespace n ON n.oid=cl.relnamespace WHERE n.nspname='public' AND cl.relname<>'schema_migrations'),",
  "indexes AS (SELECT count(*)::text n,md5(string_agg(pg_get_indexdef(i.indexrelid),'|' ORDER BY idx.relname)) h FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid JOIN pg_class tbl ON tbl.oid=i.indrelid JOIN pg_namespace n ON n.oid=idx.relnamespace WHERE n.nspname='public' AND tbl.relname<>'schema_migrations'),",
  "functions AS (SELECT count(*)::text n,md5(string_agg(pg_get_functiondef(p.oid),'|' ORDER BY p.proname)) h FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace LEFT JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.refclassid='pg_extension'::regclass AND d.deptype='e' WHERE n.nspname='public' AND d.objid IS NULL AND p.prokind IN ('f','p')),",
  "triggers AS (SELECT count(*)::text n,md5(string_agg(pg_get_triggerdef(t.oid),'|' ORDER BY c.relname,t.tgname)) h FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname<>'schema_migrations' AND NOT t.tgisinternal),",
  "sequences AS (SELECT count(*)::text n,md5(string_agg(c.relname||':'||s.seqtypid::text||':'||s.seqstart::text||':'||s.seqincrement::text||':'||s.seqmin::text||':'||s.seqmax::text||':'||s.seqcache::text||':'||s.seqcycle::text,'|' ORDER BY c.relname)) h FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_sequence s ON s.seqrelid=c.oid WHERE n.nspname='public' AND c.relkind='S'),",
  "types AS (SELECT count(*)::text n,md5(string_agg(t.typname||':'||t.typtype::text||':'||coalesce((SELECT string_agg(e.enumlabel,',' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid),''),'|' ORDER BY t.typname)) h FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype IN ('e','d')),",
  "extensions AS (SELECT count(*)::text n,md5(string_agg(e.extname||':'||e.extversion||':'||n.nspname,'|' ORDER BY e.extname)) h FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname<>'plpgsql')",
  "SELECT (SELECT n FROM tables) tables,(SELECT h FROM tables) tables_hash,(SELECT n FROM columns) columns,(SELECT h FROM columns) columns_hash,(SELECT n FROM constraints) constraints,(SELECT h FROM constraints) constraints_hash,(SELECT n FROM indexes) indexes,(SELECT h FROM indexes) indexes_hash,(SELECT n FROM functions) functions,(SELECT h FROM functions) functions_hash,(SELECT n FROM triggers) triggers,(SELECT h FROM triggers) triggers_hash,(SELECT n FROM sequences) sequences,(SELECT h FROM sequences) sequences_hash,(SELECT n FROM types) types,(SELECT h FROM types) types_hash,(SELECT n FROM extensions) extensions,(SELECT h FROM extensions) extensions_hash"
].join("\n");

const HELP = [
  "TelegramYar database migration runner (Preview only)", "",
  "Commands:",
  "  status           Show recorded migrations",
  "  verify-baseline  Verify the database matches the Preview baseline",
  "  mark-baseline    Record an existing matching database; does not run DDL",
  "  apply-baseline   Build the baseline on an empty database only",
  "  apply            Apply future db/migrations files starting at 0011", "",
  "Required environment:",
  "  DB_TARGET=preview",
  "  DATABASE_URL=<telegram_saas_owner connection string>", "",
  "Historical db/migrations 0002-0010 and the date-stamped migrations/ directory",
  "are retained for audit but are not replayed by this runner."
].join("\n");

function checksum(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function assertBaselineSignature(client) {
  const result = await client.query(SIGNATURE_SQL);
  const actual = result.rows[0];
  const mismatches = Object.keys(EXPECTED).filter((key) => String(actual[key]) !== EXPECTED[key]);
  if (mismatches.length) {
    const details = mismatches.map((key) => key + ": expected " + EXPECTED[key] + ", got " + actual[key]).join("\n");
    throw new Error("Database schema does not match the recorded Preview baseline:\n" + details);
  }
  return actual;
}

async function historyExists(client) {
  const result = await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present");
  return result.rows[0].present === true;
}

async function ensureHistoryTable(client) {
  await client.query(
    "CREATE TABLE IF NOT EXISTS public.schema_migrations (" +
    "version text PRIMARY KEY, name text NOT NULL, checksum char(64) NOT NULL, " +
    "applied_at timestamptz NOT NULL DEFAULT now(), applied_by text NOT NULL DEFAULT current_user)"
  );
}

async function recordBaseline(client, baselineChecksum) {
  const existing = await client.query("SELECT checksum FROM public.schema_migrations WHERE version=$1", [BASELINE_VERSION]);
  if (existing.rowCount) {
    if (existing.rows[0].checksum.trim() !== baselineChecksum) throw new Error("Recorded baseline checksum differs from the repository snapshot.");
    return false;
  }
  const any = await client.query("SELECT version FROM public.schema_migrations LIMIT 1");
  if (any.rowCount) throw new Error("Migration history contains entries but not the baseline; refusing to infer history.");
  await client.query(
    "INSERT INTO public.schema_migrations(version,name,checksum) VALUES($1,$2,$3)",
    [BASELINE_VERSION, "Preview schema baseline 2026-12-09", baselineChecksum]
  );
  return true;
}

async function showStatus(client) {
  if (!(await historyExists(client))) {
    console.log("schema_migrations is not initialized.");
    return;
  }
  const result = await client.query("SELECT version,name,checksum,applied_at,applied_by FROM public.schema_migrations ORDER BY version");
  if (!result.rowCount) {
    console.log("schema_migrations exists but contains no records.");
    return;
  }
  for (const row of result.rows) {
    console.log(row.version + " | " + row.name + " | " + row.applied_at.toISOString() + " | " + row.applied_by);
  }
}

async function markBaseline(client, baselineChecksum) {
  await assertBaselineSignature(client);
  await ensureHistoryTable(client);
  const inserted = await recordBaseline(client, baselineChecksum);
  console.log(inserted ? "Existing database recorded at the verified baseline; no DDL was applied." : "Baseline was already recorded with the matching checksum.");
}

async function applyBaseline(client, baselineSql, baselineChecksum) {
  const existing = await client.query(
    "SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace " +
    "WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m') AND c.relname<>'schema_migrations'"
  );
  if (existing.rows[0].count !== 0) {
    throw new Error("apply-baseline is allowed only on an empty public schema. Use verify-baseline then mark-baseline for an existing database.");
  }
  const body = baselineSql.replace(/^\\s*BEGIN;\\s*/i, "").replace(/\\s*COMMIT;\\s*$/i, "");
  await client.query("BEGIN");
  try {
    await client.query(body);
    await assertBaselineSignature(client);
    await ensureHistoryTable(client);
    await recordBaseline(client, baselineChecksum);
    await client.query("COMMIT");
    console.log("Baseline applied to an empty database and verified.");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  }
}

async function applyFutureMigrations(client, baselineChecksum) {
  if (!(await historyExists(client))) throw new Error("No migration history found. Run mark-baseline or apply-baseline first.");
  const baseline = await client.query("SELECT checksum FROM public.schema_migrations WHERE version=$1", [BASELINE_VERSION]);
  if (!baseline.rowCount || baseline.rows[0].checksum.trim() !== baselineChecksum) {
    throw new Error("The verified baseline record is missing or has a different checksum.");
  }
  const names = (await readdir(MIGRATIONS_DIR))
    .filter((name) => /^\\d{4}_[a-z0-9_-]+\\.sql$/i.test(name) && Number(name.slice(0, 4)) >= 11)
    .sort();
  if (!names.length) {
    console.log("No new migrations (0011 or later) are pending.");
    return;
  }
  for (const name of names) {
    const version = name.slice(0, 4);
    const sql = await readFile(resolve(MIGRATIONS_DIR, name), "utf8");
    const fileChecksum = checksum(sql);
    const existing = await client.query("SELECT checksum FROM public.schema_migrations WHERE version=$1", [version]);
    if (existing.rowCount) {
      if (existing.rows[0].checksum.trim() !== fileChecksum) throw new Error("Checksum mismatch for already-applied migration " + version + ".");
      console.log("Already applied: " + name);
      continue;
    }
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query(
        "INSERT INTO public.schema_migrations(version,name,checksum) VALUES($1,$2,$3)",
        [version, name, fileChecksum]
      );
      await client.query("COMMIT");
      console.log("Applied: " + name);
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw new Error("Migration " + name + " failed: " + (error?.message || String(error)));
    }
  }
}

async function main() {
  const command = process.argv[2] || "help";
  if (command === "help" || command === "--help" || command === "-h") {
    console.log(HELP);
    return;
  }
  if (!["status", "verify-baseline", "mark-baseline", "apply-baseline", "apply"].includes(command)) {
    throw new Error("Unknown command: " + command + "\n\n" + HELP);
  }
  if (process.env.DB_TARGET !== "preview") throw new Error("Blocked: set DB_TARGET=preview. This runner does not support Main or Production.");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");

  const baselineSql = await readFile(BASELINE_PATH, "utf8");
  const baselineChecksum = checksum(baselineSql);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 10000 });
  const client = await pool.connect();
  let locked = false;
  try {
    const identity = await client.query("SELECT current_user AS user_name,current_database() AS database_name");
    if (identity.rows[0].database_name !== "telegram_saas") throw new Error("Expected database telegram_saas, got " + identity.rows[0].database_name + ".");
    if (identity.rows[0].user_name !== "telegram_saas_owner") throw new Error("Connect as telegram_saas_owner; current_user is " + identity.rows[0].user_name + ".");
    await client.query("SET search_path TO pg_catalog, public");
    await client.query("SELECT pg_advisory_lock(hashtext('telegramyar_schema_migrations'))");
    locked = true;

    if (command === "status") await showStatus(client);
    else if (command === "verify-baseline") {
      const signature = await assertBaselineSignature(client);
      console.log("Database matches Preview baseline: " + signature.tables + " tables, " + signature.columns + " columns.");
    } else if (command === "mark-baseline") await markBaseline(client, baselineChecksum);
    else if (command === "apply-baseline") await applyBaseline(client, baselineSql, baselineChecksum);
    else if (command === "apply") await applyFutureMigrations(client, baselineChecksum);
  } finally {
    if (locked) {
      try { await client.query("SELECT pg_advisory_unlock(hashtext('telegramyar_schema_migrations'))"); } catch {}
    }
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || String(error));
  process.exitCode = 1;
});
