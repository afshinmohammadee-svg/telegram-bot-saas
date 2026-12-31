#!/usr/bin/env node
/**
 * Production migration runner for Hira (telegram-bot-saas).
 *
 * Why a separate runner: scripts/db-migrate.mjs is intentionally Preview-only
 * (DB_TARGET=preview) and must never be pointed at Neon Main/Production.
 * This runner keeps the exact same ledger semantics
 * (public.schema_migrations: version, name, checksum sha256, applied_at,
 * applied_by) so Preview, the rehearsal branch and Production stay comparable.
 *
 * Safety model:
 *   - DATABASE_URL comes from the environment only and is never printed.
 *   - MIGRATION_TARGET must be set explicitly: production | rehearsal.
 *   - Applying to production additionally requires --confirm-production.
 *   - plan / --dry-run / status are read-only (read-only session, no DDL,
 *     the ledger table is NOT created).
 *   - A session advisory lock (same key as the Preview runner) prevents two
 *     runners from migrating the same database at once.
 *   - Preflight verifies the checksum of every already-applied migration in
 *     the plan; any mismatch is a hard stop before anything is applied.
 *   - Each migration runs in its own transaction together with its ledger
 *     row, except statements PostgreSQL forbids inside a transaction block
 *     (CREATE/DROP INDEX CONCURRENTLY, ALTER TYPE ... ADD VALUE, VACUUM,
 *     REINDEX CONCURRENTLY), which run outside a transaction with a warning.
 *
 * Migration set (same order as the 2026-12-30 rehearsal):
 *   1. Optional, only with --include-legacy-reconciliation:
 *      db/production-rehearsal/0001-main-schema-reconciliation.sql,
 *      recorded as version 0001_preview_baseline with the checksum of
 *      db/schema/preview-baseline-2026-12-09.sql (mirrors the rehearsal
 *      runner). Without the flag, that baseline record must already exist.
 *   2. db/migrations/0011_*.sql and later, in filename order.
 *      Historical 0002-0010 files are never replayed.
 *   3. Optional, only with --include-legacy-reconciliation and no --to limit:
 *      the two legacy backfills from db/production-rehearsal/ (0002, 0003).
 */
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE_PATH = resolve(ROOT, "db/schema/preview-baseline-2026-12-09.sql");
const MIGRATIONS_DIR = resolve(ROOT, "db/migrations");
const REHEARSAL_DIR = resolve(ROOT, "db/production-rehearsal");
const BASELINE_VERSION = "0001_preview_baseline";
const BASELINE_NAME = "Preview schema baseline 2026-12-09";
const LOCK_KEY = "telegramyar_schema_migrations"; // same key as db-migrate.mjs
const NON_TRANSACTIONAL = [
  /\bcreate\s+(unique\s+)?index\s+concurrently\b/i,
  /\bdrop\s+index\s+concurrently\b/i,
  /\breindex\s+.*\bconcurrently\b/i,
  /\balter\s+type\s+.*\badd\s+value\b/i,
  /^\s*vacuum\b/im,
];

const HELP = [
  "Hira production migration runner",
  "",
  "Commands:",
  "  plan                 Read-only: list applied / pending / mismatched migrations",
  "  status               Read-only: show the migration ledger",
  "  apply                Apply pending migrations (one transaction each)",
  "  list-files           Offline: list migration files + sha256, no database needed",
  "",
  "Flags:",
  "  --dry-run                        Same as plan; never writes anything",
  "  --confirm-production             Required together with MIGRATION_TARGET=production to apply",
  "  --include-legacy-reconciliation  Also run db/production-rehearsal 0001 (recorded as the",
  "                                   baseline) before 0011+, and the 0002/0003 legacy",
  "                                   backfills after. First production rollout only;",
  "                                   requires final review + a restorable backup.",
  "  --to=NNNN                        Stop after migration NNNN (skips the backfills)",
  "",
  "Required environment (apply / plan / status):",
  "  MIGRATION_TARGET=production|rehearsal",
  "  DATABASE_URL=<owner connection string>   (env only, never printed)",
  "",
  "Optional environment:",
  "  NEON_BRANCH_ID=<branch id>   If set, the connected Neon branch must match it.",
  "                               Strongly recommended for production (Main branch id).",
  "  MIGRATION_EXPECTED_DATABASE  Default: telegram_saas",
  "  MIGRATION_EXPECTED_USER      Default: telegram_saas_owner",
  "",
  "Examples:",
  "  MIGRATION_TARGET=production DATABASE_URL=... npm run db:migrate:dry",
  "  MIGRATION_TARGET=production DATABASE_URL=... npm run db:migrate:production -- --confirm-production",
  "",
  "See docs/production-migration-backup-rollback.md before applying to production.",
].join("\n");

function checksum(value) {
  return createHash("sha256").update(value).digest("hex");
}

function stripTransactionWrapper(sql) {
  return sql.replace(/^\s*BEGIN;\s*/i, "").replace(/\s*COMMIT;\s*$/i, "");
}

function parseArgs(argv) {
  const flags = { dryRun: false, confirmProduction: false, includeLegacy: false, to: null };
  let command = null;
  for (const arg of argv) {
    if (arg === "--dry-run") flags.dryRun = true;
    else if (arg === "--confirm-production") flags.confirmProduction = true;
    else if (arg === "--include-legacy-reconciliation") flags.includeLegacy = true;
    else if (arg.startsWith("--to=")) {
      const value = arg.slice("--to=".length);
      if (!/^\d{4}$/.test(value)) throw new Error("--to must be a 4-digit migration number, got: " + value);
      flags.to = Number(value);
    } else if (arg === "--help" || arg === "-h" || arg === "help") command = "help";
    else if (!arg.startsWith("-") && command === null) command = arg;
    else throw new Error("Unknown argument: " + arg + "\n\n" + HELP);
  }
  if (flags.dryRun && (command === null || command === "apply")) command = "plan";
  return { command: command || "help", flags };
}

/** Build the ordered plan of steps without touching the database. */
async function buildPlan(flags) {
  const baselineSql = await readFile(BASELINE_PATH, "utf8");
  const baselineChecksum = checksum(baselineSql);
  const steps = [];

  if (flags.includeLegacy) {
    const sql = await readFile(resolve(REHEARSAL_DIR, "0001-main-schema-reconciliation.sql"), "utf8");
    steps.push({
      version: BASELINE_VERSION,
      name: BASELINE_NAME,
      fileLabel: "db/production-rehearsal/0001-main-schema-reconciliation.sql",
      sql,
      // Mirrors the rehearsal runner: the reconciliation is recorded with the
      // baseline snapshot checksum, not with its own file checksum.
      expectedChecksum: baselineChecksum,
      guard: true,
    });
  }

  const names = (await readdir(MIGRATIONS_DIR))
    .filter((name) => /^\d{4}_[a-z0-9_-]+\.sql$/i.test(name) && Number(name.slice(0, 4)) >= 11)
    .sort();
  const seen = new Map();
  for (const name of names) {
    const version = name.slice(0, 4);
    if (seen.has(version)) {
      throw new Error("Duplicate migration version " + version + ": " + seen.get(version) + " and " + name + ". Refusing to guess an order.");
    }
    seen.set(version, name);
    if (flags.to !== null && Number(version) > flags.to) continue;
    const sql = await readFile(resolve(MIGRATIONS_DIR, name), "utf8");
    steps.push({
      version,
      name,
      fileLabel: "db/migrations/" + name,
      sql,
      expectedChecksum: checksum(sql),
      guard: false,
    });
  }

  if (flags.includeLegacy && flags.to === null) {
    for (const file of [
      { version: "0002", name: "0002-legacy-workspace-backfill.sql" },
      { version: "0003", name: "0003-legacy-crm-identity-backfill.sql" },
    ]) {
      const sql = await readFile(resolve(REHEARSAL_DIR, file.name), "utf8");
      steps.push({
        version: file.version,
        name: file.name,
        fileLabel: "db/production-rehearsal/" + file.name,
        sql,
        expectedChecksum: checksum(sql),
        guard: true,
      });
    }
  }

  return { steps, baselineChecksum };
}

async function readLedger(client) {
  const exists = await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present");
  if (!exists.rows[0].present) return null;
  const columns = await client.query(
    "SELECT column_name FROM information_schema.columns " +
    "WHERE table_schema='public' AND table_name='schema_migrations'"
  );
  const have = new Set(columns.rows.map((row) => row.column_name));
  const required = ["version", "name", "checksum", "applied_at"];
  const missing = required.filter((column) => !have.has(column));
  if (missing.length) {
    throw new Error(
      "public.schema_migrations exists but is missing column(s): " + missing.join(", ") +
      ". Refusing to migrate against an unexpected ledger shape."
    );
  }
  const rows = await client.query(
    "SELECT version, name, checksum, applied_at FROM public.schema_migrations ORDER BY version"
  );
  return new Map(rows.rows.map((row) => [row.version, { ...row, checksum: String(row.checksum).trim() }]));
}

/** Compare plan vs ledger. Returns {pending, applied, mismatches, unknown}. */
function diffPlan(steps, ledger, baselineChecksum, includeLegacy) {
  const pending = [];
  const applied = [];
  const mismatches = [];
  const plannedVersions = new Set(steps.map((step) => step.version));

  if (!includeLegacy) {
    const baseline = ledger?.get(BASELINE_VERSION);
    if (!baseline) {
      mismatches.push({
        version: BASELINE_VERSION,
        detail: "baseline record is missing (run the first rollout with --include-legacy-reconciliation, after review + backup)",
      });
    } else if (baseline.checksum !== baselineChecksum) {
      mismatches.push({ version: BASELINE_VERSION, detail: "recorded baseline checksum differs from db/schema/preview-baseline-2026-12-09.sql" });
    } else {
      applied.push({ version: BASELINE_VERSION, name: BASELINE_NAME });
    }
    plannedVersions.add(BASELINE_VERSION);
  }

  for (const step of steps) {
    const recorded = ledger?.get(step.version);
    if (!recorded) pending.push(step);
    else if (recorded.checksum !== step.expectedChecksum) {
      mismatches.push({
        version: step.version,
        detail: step.fileLabel + " was already applied with a different checksum " +
          "(recorded " + recorded.checksum.slice(0, 12) + "…, file " + step.expectedChecksum.slice(0, 12) +
          "…). An applied migration file must never be edited; add a new migration instead.",
      });
    } else applied.push(step);
  }

  const unknown = ledger ? [...ledger.keys()].filter((version) => !plannedVersions.has(version)) : [];
  return { pending, applied, mismatches, unknown };
}

function printPlan({ pending, applied, mismatches, unknown }, ledger) {
  if (ledger === null) console.log("Ledger: public.schema_migrations does not exist yet (nothing recorded as applied).");
  console.log("Applied: " + applied.length);
  for (const step of applied) console.log("  [applied] " + step.version + "  " + step.name);
  console.log("Pending: " + pending.length);
  for (const step of pending) {
    const note = NON_TRANSACTIONAL.some((pattern) => pattern.test(step.sql)) ? "  (non-transactional statements)" : "";
    console.log("  [pending] " + step.version + "  " + step.fileLabel + note);
  }
  if (unknown.length) {
    console.log("Ledger entries not in this plan (left untouched): " + unknown.join(", "));
  }
  if (mismatches.length) {
    console.log("BLOCKERS: " + mismatches.length);
    for (const mismatch of mismatches) console.log("  [blocked] " + mismatch.version + "  " + mismatch.detail);
  }
}

async function ensureLedger(client) {
  await client.query(
    "CREATE TABLE IF NOT EXISTS public.schema_migrations (" +
    "version text PRIMARY KEY, name text NOT NULL, checksum char(64) NOT NULL, " +
    "applied_at timestamptz NOT NULL DEFAULT now(), applied_by text NOT NULL DEFAULT current_user)"
  );
  // Migration 0019 revokes runtime access; do the same immediately if the
  // ledger had to be created here, before 0019 has run.
  await client.query(
    "DO $$ BEGIN " +
    "IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_preview_runtime') THEN " +
    "REVOKE ALL ON public.schema_migrations FROM app_preview_runtime; " +
    "END IF; END $$"
  );
}

async function applyStep(client, step) {
  const body = stripTransactionWrapper(step.sql);
  const nonTransactional = NON_TRANSACTIONAL.some((pattern) => pattern.test(body));
  if (nonTransactional) {
    console.log("WARNING: " + step.fileLabel + " contains statements that cannot run inside a " +
      "transaction. Running it outside a transaction; if it fails midway, inspect the schema " +
      "manually before re-running (the ledger row is only written after success).");
    if (step.guard) await client.query("SELECT set_config('telegramyar.allow_main_reconciliation','true',false)");
    try {
      await client.query(body);
    } finally {
      if (step.guard) await client.query("SELECT set_config('telegramyar.allow_main_reconciliation','false',false)").catch(() => {});
    }
    await client.query(
      "INSERT INTO public.schema_migrations(version,name,checksum) VALUES($1,$2,$3)",
      [step.version, step.name, step.expectedChecksum]
    );
    console.log("Applied (non-transactional): " + step.fileLabel);
    return;
  }
  await client.query("BEGIN");
  try {
    // Fail fast instead of queueing behind a long-running transaction and
    // blocking the application behind our lock requests.
    await client.query("SET LOCAL lock_timeout = '15s'");
    if (step.guard) await client.query("SELECT set_config('telegramyar.allow_main_reconciliation','true',true)");
    await client.query(body);
    await client.query(
      "INSERT INTO public.schema_migrations(version,name,checksum) VALUES($1,$2,$3)",
      [step.version, step.name, step.expectedChecksum]
    );
    await client.query("COMMIT");
    console.log("Applied: " + step.fileLabel);
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw new Error("Migration " + step.fileLabel + " failed and was rolled back: " + (error?.message || String(error)));
  }
}

function scrubSecrets(text) {
  let out = String(text);
  if (process.env.DATABASE_URL) out = out.split(process.env.DATABASE_URL).join("<DATABASE_URL redacted>");
  return out.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "<connection string redacted>");
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (command === "help") {
    console.log(HELP);
    return;
  }
  if (!["plan", "status", "apply", "list-files"].includes(command)) {
    throw new Error("Unknown command: " + command + "\n\n" + HELP);
  }

  const { steps, baselineChecksum } = await buildPlan(flags);

  if (command === "list-files") {
    for (const step of steps) console.log(step.version + "  " + step.expectedChecksum + "  " + step.fileLabel);
    console.log("Total: " + steps.length + " step(s). Offline listing only; nothing was applied.");
    return;
  }

  // --- Target gates, checked before any connection is opened. ---
  const target = process.env.MIGRATION_TARGET;
  if (target !== "production" && target !== "rehearsal") {
    throw new Error("Blocked: set MIGRATION_TARGET=production or MIGRATION_TARGET=rehearsal explicitly. " +
      "This runner never guesses its target. (Preview uses scripts/db-migrate.mjs with DB_TARGET=preview.)");
  }
  if (process.env.DB_TARGET === "preview") {
    throw new Error("Blocked: DB_TARGET=preview is set. Use scripts/db-migrate.mjs for Preview; " +
      "unset DB_TARGET before running the production runner.");
  }
  if (command === "apply" && target === "production" && !flags.confirmProduction) {
    throw new Error("Blocked: refusing to apply to production without --confirm-production " +
      "(MIGRATION_TARGET=production alone is not enough). Run plan/--dry-run first, take a backup, " +
      "then re-run apply with --confirm-production. See docs/production-migration-backup-rollback.md.");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required (environment only; it is never printed).");
  }

  const expectedDatabase = process.env.MIGRATION_EXPECTED_DATABASE || "telegram_saas";
  const expectedUser = process.env.MIGRATION_EXPECTED_USER || "telegram_saas_owner";
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 10000,
    application_name: "hira-migrate-production",
  });
  const client = await pool.connect();
  let locked = false;
  try {
    const identity = await client.query(
      "SELECT current_user AS user_name, current_database() AS database_name, " +
      "current_setting('neon.branch_id', true) AS branch_id"
    );
    const { user_name: userName, database_name: databaseName, branch_id: branchId } = identity.rows[0];
    if (databaseName !== expectedDatabase) {
      throw new Error("Expected database " + expectedDatabase + ", got " + databaseName + ". Refusing to continue.");
    }
    if (userName !== expectedUser) {
      throw new Error("Connect as " + expectedUser + " (owner); current_user is " + userName + ". Refusing to continue.");
    }
    if (process.env.NEON_BRANCH_ID && branchId !== process.env.NEON_BRANCH_ID) {
      throw new Error("Connected Neon branch (" + (branchId || "unknown") + ") does not match NEON_BRANCH_ID. Refusing to continue.");
    }
    console.log("Target: " + target + " | database: " + databaseName + " | user: " + userName +
      " | neon branch: " + (branchId || "unknown") + " | mode: " + command);

    await client.query("SET search_path TO pg_catalog, public");

    const lock = await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS locked", [LOCK_KEY]);
    if (!lock.rows[0].locked) {
      throw new Error("Another migration runner holds the advisory lock on this database. Wait for it to finish; do not run migrations in parallel.");
    }
    locked = true;
    // plan/status must be physically unable to write, ledger creation included.
    if (command !== "apply") await client.query("SET default_transaction_read_only = on");

    const ledger = await readLedger(client);

    if (command === "status") {
      if (ledger === null) console.log("schema_migrations is not initialized.");
      else if (ledger.size === 0) console.log("schema_migrations exists but contains no records.");
      else {
        for (const row of ledger.values()) {
          console.log(row.version + " | " + row.name + " | " + new Date(row.applied_at).toISOString());
        }
        console.log("Total migration records: " + ledger.size);
      }
      return;
    }

    const diff = diffPlan(steps, ledger, baselineChecksum, flags.includeLegacy);
    printPlan(diff, ledger);

    if (command === "plan") {
      console.log(diff.mismatches.length
        ? "Dry run only — nothing was written. Resolve the blockers above before applying."
        : "Dry run only — nothing was written.");
      if (diff.mismatches.length) process.exitCode = 1;
      return;
    }

    // apply
    if (diff.mismatches.length) {
      throw new Error("Hard stop: " + diff.mismatches.length + " blocker(s) above (checksum mismatch or missing baseline). Nothing was applied.");
    }
    if (!diff.pending.length) {
      console.log("Nothing to apply; database is up to date with this plan.");
      return;
    }
    if (ledger === null) await ensureLedger(client);
    for (const step of diff.pending) await applyStep(client, step);

    const after = diffPlan(steps, await readLedger(client), baselineChecksum, flags.includeLegacy);
    if (after.pending.length || after.mismatches.length) {
      throw new Error("Post-apply verification failed: still pending=" + after.pending.length +
        ", blockers=" + after.mismatches.length + ". Inspect the ledger before deploying.");
    }
    console.log("Done. Applied " + diff.pending.length + " migration(s); ledger verified (" +
      after.applied.length + " applied in this plan).");
  } finally {
    if (locked) {
      try {
        await client.query("SET default_transaction_read_only = off");
        await client.query("SELECT pg_advisory_unlock(hashtext($1))", [LOCK_KEY]);
      } catch {}
    }
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(scrubSecrets(error?.stack || error?.message || String(error)));
  process.exitCode = 1;
});
