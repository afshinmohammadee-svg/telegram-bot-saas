#!/usr/bin/env node
/**
 * Logical backup (pg_dump, custom format) for Hira (telegram-bot-saas).
 *
 * - DATABASE_URL comes from the environment only and is never printed.
 *   It is parsed and handed to pg_dump through PG* environment variables,
 *   never as a command-line argument (argv is visible in `ps`).
 * - MIGRATION_TARGET must be set explicitly; backing up production also
 *   requires --confirm-production, so a production dump is never created
 *   by accident.
 * - Output goes to $BACKUP_DIR or ~/hira-db-backups (outside the repo, so a
 *   production dump can never be committed by mistake), timestamped, with a
 *   .sha256 sidecar. Restore is verified with `pg_restore --list` when
 *   pg_restore is available.
 * - If pg_dump is not installed, this script says so and points at the Neon
 *   branch/snapshot procedure in docs/production-migration-backup-rollback.md,
 *   which is the primary pre-migration backup for Neon anyway.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const HELP = [
  "Hira database backup (pg_dump, custom format)",
  "",
  "Usage:",
  "  MIGRATION_TARGET=production DATABASE_URL=... node scripts/db-backup.mjs --confirm-production",
  "  MIGRATION_TARGET=rehearsal  DATABASE_URL=... node scripts/db-backup.mjs",
  "",
  "Flags:",
  "  --dry-run             Check pg_dump + target and show the planned file; dump nothing",
  "  --confirm-production  Required when MIGRATION_TARGET=production",
  "  --out-dir=<path>      Override backup directory (default: $BACKUP_DIR or ~/hira-db-backups)",
  "",
  "Environment:",
  "  DATABASE_URL      Owner connection string (env only, never printed).",
  "                    Use the direct (non-pooler) Neon endpoint for pg_dump.",
  "  MIGRATION_TARGET  production | rehearsal",
  "  BACKUP_DIR        Optional output directory.",
  "",
  "Neon branch snapshots are the primary pre-migration backup; see",
  "docs/production-migration-backup-rollback.md.",
].join("\n");

function parseArgs(argv) {
  const flags = { dryRun: false, confirmProduction: false, outDir: null };
  for (const arg of argv) {
    if (arg === "--dry-run") flags.dryRun = true;
    else if (arg === "--confirm-production") flags.confirmProduction = true;
    else if (arg.startsWith("--out-dir=")) flags.outDir = arg.slice("--out-dir=".length);
    else if (arg === "--help" || arg === "-h" || arg === "help") return { help: true, flags };
    else throw new Error("Unknown argument: " + arg + "\n\n" + HELP);
  }
  return { help: false, flags };
}

function run(command, args, env) {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => resolvePromise({ code: null, error, stdout, stderr }));
    child.on("close", (code) => resolvePromise({ code, error: null, stdout, stderr }));
  });
}

function scrub(text) {
  let out = String(text);
  if (process.env.DATABASE_URL) out = out.split(process.env.DATABASE_URL).join("<DATABASE_URL redacted>");
  return out.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "<connection string redacted>");
}

/** Parse DATABASE_URL into PG* env vars for libpq tools. Never logs values. */
function pgEnvFromUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error("DATABASE_URL must be a postgres:// URL.");
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!database) throw new Error("DATABASE_URL does not name a database.");
  const env = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGDATABASE: database,
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGAPPNAME: "hira-db-backup",
  };
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode) env.PGSSLMODE = sslmode;
  delete env.DATABASE_URL;
  return { env, host: url.hostname, database };
}

function timestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
    "-" + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function main() {
  const { help, flags } = parseArgs(process.argv.slice(2));
  if (help) {
    console.log(HELP);
    return;
  }
  const target = process.env.MIGRATION_TARGET;
  if (target !== "production" && target !== "rehearsal") {
    throw new Error("Blocked: set MIGRATION_TARGET=production or MIGRATION_TARGET=rehearsal explicitly.");
  }
  if (target === "production" && !flags.confirmProduction) {
    throw new Error("Blocked: refusing to dump production without --confirm-production.");
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required (environment only; it is never printed).");

  const { env, host, database } = pgEnvFromUrl(process.env.DATABASE_URL);
  if (host.includes("-pooler")) {
    console.log("WARNING: DATABASE_URL points at a Neon pooler endpoint. pg_dump should use the " +
      "direct (non-pooler) endpoint; the dump may fail or be incomplete through the pooler.");
  }
  const outDir = resolve(flags.outDir || process.env.BACKUP_DIR || join(homedir(), "hira-db-backups"));
  const fileName = database + "-" + target + "-" + timestamp() + ".dump";
  const outPath = join(outDir, fileName);
  console.log("Target: " + target + " | database: " + database + " | host: " + host);
  console.log("Planned backup file: " + outPath);

  const version = await run("pg_dump", ["--version"], env);
  if (version.error?.code === "ENOENT") {
    console.error("pg_dump is not installed on this machine, so no logical dump was taken.");
    console.error("Use the Neon branch/snapshot backup instead (primary method for Neon), or install");
    console.error("the PostgreSQL client tools matching the server major version, then re-run.");
    console.error("Procedure: docs/production-migration-backup-rollback.md");
    process.exitCode = 2;
    return;
  }
  if (version.code !== 0) throw new Error("pg_dump --version failed: " + scrub(version.stderr.trim()));
  console.log(version.stdout.trim());

  if (flags.dryRun) {
    console.log("Dry run only — nothing was dumped.");
    return;
  }

  await mkdir(outDir, { recursive: true });
  const dump = await run("pg_dump", ["--format=custom", "--file=" + outPath], env);
  if (dump.code !== 0) {
    throw new Error("pg_dump failed (exit " + dump.code + "): " + scrub(dump.stderr.trim() || "no error output"));
  }
  const info = await stat(outPath);
  if (info.size === 0) throw new Error("pg_dump produced an empty file: " + outPath);
  const digest = await sha256File(outPath);
  await writeFile(outPath + ".sha256", digest + "  " + fileName + "\n", "utf8");
  console.log("Backup written: " + outPath + " (" + info.size + " bytes)");
  console.log("SHA-256: " + digest + " (sidecar: " + fileName + ".sha256)");

  const list = await run("pg_restore", ["--list", outPath], env);
  if (list.error?.code === "ENOENT") {
    console.log("pg_restore not installed; archive listing check skipped. Verify the restore on a Neon branch before relying on this file.");
  } else if (list.code !== 0) {
    throw new Error("pg_restore --list could not read the archive: " + scrub(list.stderr.trim()));
  } else {
    const entries = list.stdout.split("\n").filter((line) => line && !line.startsWith(";")).length;
    console.log("Archive check: pg_restore --list OK, " + entries + " entries.");
  }
  console.log("Next: test-restore this file into a throwaway Neon branch (see the runbook) before migrating production.");
}

main().catch((error) => {
  console.error(scrub(error?.stack || error?.message || String(error)));
  process.exitCode = 1;
});
