# Production migration, backup & rollback runbook

## خلاصه فارسی

- `scripts/db-migrate.mjs` فقط برای Preview است و هرگز نباید روی Neon Main/Production اجرا شود.
  برای Production از `scripts/migrate-production.mjs` استفاده می‌شود؛ همان دفتر ثبت
  (`public.schema_migrations` با `version`، `name`، checksum از نوع SHA-256 و `applied_at`) را نگه می‌دارد.
- قبل از هر Migration روی Production، به‌ترتیب: (۱) از Main یک شاخه Neon به‌عنوان بکاپ/تمرین بساز،
  (۲) همان Migrationها را اول روی آن شاخه اجرا و تست کن، (۳) روی Production فقط `--dry-run` بگیر،
  (۴) بکاپ منطقی با `pg_dump` بگیر و بازیابی‌اش را روی یک شاخه آزمایشی امتحان کن،
  (۵) بعد با تأیید صریح (`--confirm-production`) اجرا کن.
- اجرای واقعی روی Production بدون هر دو شرط رد می‌شود: `MIGRATION_TARGET=production` و `--confirm-production`.
  `DATABASE_URL` فقط از محیط خوانده می‌شود و هیچ‌جا چاپ نمی‌شود.
- اگر checksum یک Migration اجراشده با فایل داخل ریپو فرق داشته باشد، runner قبل از اجرای هر چیز
  متوقف می‌شود (hard stop). فایل Migration اجراشده را هرگز ویرایش نکن؛ Migration جدید اضافه کن.
- هر Migration داخل تراکنش خودش اجرا می‌شود؛ اگر خطا بدهد، همان یکی برمی‌گردد (rollback) و
  Migrationهای قبلی اجراشده باقی می‌مانند. راه برگشت کلی یا «fix-forward» با Migration جدید است
  یا بازیابی از شاخه بکاپ Neon / فایل `pg_dump` طبق درخت تصمیم پایین.
- اولین انتشار Production علاوه بر `0011` تا آخرین Migration، به reconciliation و backfillهای
  `db/production-rehearsal/` هم نیاز دارد و فقط با فلگ `--include-legacy-reconciliation` اجرا می‌شوند.
  تمرین ۳۰ دسامبر فقط تا `0045` بود؛ قبل از Production باید تمرین تازه‌ای روی کپی جدید Main
  شامل همه Migrationهای فعلی (تا آخرین فایل، `0055` هنگام نوشتن) سبز شود.
- مانع CPU در `/api/overview` (خطای `exceededCpu` در سقف ۱۰ms) هنوز باید دوباره تست شود؛
  برنامه اندازه‌گیری و معیار تصمیم برای Workers Paid در بخش آخر آمده است.
- این runner و اسکریپت بکاپ هنوز روی هیچ دیتابیس واقعی اجرا نشده‌اند؛ اولین اجرا باید روی
  شاخه تمرینی Neon باشد، نه Main.

---

## Tools

| Purpose | Command |
|---|---|
| Offline file list + checksums | `node scripts/migrate-production.mjs list-files` |
| Dry run (read-only plan) | `npm run db:migrate:dry` |
| Ledger status (read-only) | `node scripts/migrate-production.mjs status` |
| Apply | `npm run db:migrate:production -- --confirm-production` |
| Logical backup | `npm run db:backup -- --confirm-production` |
| Backup preflight only | `npm run db:backup:dry` |

Environment for every database command (set in the shell / secret store, never commit, never paste into chat):

```bash
export MIGRATION_TARGET=production        # or: rehearsal
export DATABASE_URL='postgresql://...'    # owner role; direct (non-pooler) endpoint for pg_dump
export NEON_BRANCH_ID='br-...'            # recommended: runner refuses a different branch
```

The runner also refuses: a database other than `telegram_saas`, a user other than
`telegram_saas_owner`, `DB_TARGET=preview` left set in the shell, a second runner
holding the advisory lock, duplicate migration versions, and any checksum mismatch
on an already-applied migration. Overrides `MIGRATION_EXPECTED_DATABASE` /
`MIGRATION_EXPECTED_USER` exist for rehearsal branches only.

## 1. Pre-migration backup (both layers, in this order)

### 1a. Neon branch snapshot — primary backup

In the Neon console (project `purple-tooth-24886188`): create a branch from **Main**
named `prod-backup-YYYY-MM-DD-HHMM` **before** touching Main. This is a copy-on-write
snapshot of production data + schema and is the fastest rollback target.
Keep it until the release is verified in production (at least 7 days), then delete it.

### 1b. Logical dump — portable backup

```bash
export MIGRATION_TARGET=production
export DATABASE_URL='postgresql://...'   # direct endpoint, owner role
npm run db:backup:dry                    # checks pg_dump, prints planned file
npm run db:backup -- --confirm-production
```

Output: `~/hira-db-backups/telegram_saas-production-YYYYMMDD-HHMMSS.dump` (+ `.sha256`
sidecar), outside the repo so it cannot be committed. `pg_dump` must be installed
(PostgreSQL client tools, major version ≥ server). If it is missing, the script
exits with code 2 and takes no dump — in that case the Neon branch in 1a is the
only backup, and that must be a conscious decision, not an accident.

A backup that has never been restored is not a backup: test-restore it (section 5)
into a throwaway Neon branch before migrating production.

## 2. Neon branch rehearsal (mandatory before production)

```bash
# 1. In Neon console: create branch prod-migration-rehearsal-YYYY-MM-DD from Main.
# 2. Use THAT branch's owner connection string + branch id:
export MIGRATION_TARGET=rehearsal
export DATABASE_URL='postgresql://...'   # rehearsal branch, owner role
export NEON_BRANCH_ID='br-...'           # rehearsal branch id

npm run db:migrate:dry -- --include-legacy-reconciliation
npm run db:migrate:production -- --include-legacy-reconciliation
node scripts/migrate-production.mjs status
```

Expected order (mirrors the 2026-12-30 rehearsal, extended to the current files):

1. `db/production-rehearsal/0001-main-schema-reconciliation.sql`, recorded as
   `0001_preview_baseline` with the baseline snapshot checksum.
2. `db/migrations/0011_*.sql` … latest (`0055_*.sql` at time of writing), in order.
   Historical `0002`–`0010` are never replayed.
3. `db/production-rehearsal/0002-legacy-workspace-backfill.sql`, then
   `0003-legacy-crm-identity-backfill.sql`.

Then verify on the rehearsal branch before going further: ledger row count,
workspace/bot/license/subscription mapping counts, RLS isolation per owner,
runtime role has no access to `schema_migrations`, and the app smoke flows
(login, panels, booking, deposit) against the rehearsal branch. Delete the
rehearsal branch only after production is verified; keep the backup branch (1a).

Note: the pinned `scripts/db-migrate-main-rehearsal.mjs` only accepts the old
branch `br-aged-sea-bhzgfpig`; new rehearsals use `migrate-production.mjs` with
`MIGRATION_TARGET=rehearsal` as above.

## 3. Apply to production

Preconditions: rehearsal green on a fresh copy of Main, backup branch created,
dump taken + test-restored, CI green including the `/api/overview` CPU retest
(section 6), PR approved. Migration and Worker deploy are separate steps.

```bash
export MIGRATION_TARGET=production
export DATABASE_URL='postgresql://...'   # Main, owner role
export NEON_BRANCH_ID='br-...'           # Main branch id

npm run db:migrate:dry -- --include-legacy-reconciliation   # read-only; review pending list
npm run db:migrate:production -- --include-legacy-reconciliation --confirm-production
node scripts/migrate-production.mjs status
```

- First production rollout only: `--include-legacy-reconciliation`.
  Later releases: drop that flag; the runner then requires the baseline record
  to already exist and applies only new `db/migrations` files.
- `--to=NNNN` stops after migration `NNNN` (and skips the backfills) if a
  staged rollout is ever needed.
- Each migration runs in its own transaction with `lock_timeout=15s`, together
  with its ledger row. Statements PostgreSQL forbids in a transaction
  (`CREATE INDEX CONCURRENTLY`, `ALTER TYPE ... ADD VALUE`, …) run outside a
  transaction with a printed warning; none of the current files need this.
- Deploy the Worker only after `status` shows the expected ledger, then smoke
  test production (login, customer panel, super-admin panel, booking + deposit,
  `/api/overview`) before announcing the release.

## 4. Rollback decision tree

```
Migration failed while applying?
├─ Yes, inside its transaction → it already rolled back; earlier migrations
│  stay applied and recorded. Fix the cause, add/fix the NOT-yet-applied
│  file, re-run dry-run, then apply again. Do not edit applied files and
│  do not delete ledger rows by hand.
└─ Yes, in a non-transactional step (warning was printed) → stop, inspect
   the schema manually against the file, finish or undo its statements by
   hand, then re-run. The ledger row was not written, so the runner will
   retry that step.

All migrations applied, but the app is broken?
├─ Schema is backward-compatible with the previous Worker (the normal case:
│  additive tables/columns) → roll back the Worker deploy only. Leave the
│  schema and ledger as they are; fix forward with a new migration.
├─ Data was corrupted / wrongly backfilled, but writes since the migration
│  are few and known → stop writes (maintenance), repair with a new
│  corrective migration rehearsed on the backup branch first.
└─ Data loss or unrecoverable corruption → restore from backup (section 5).
   Accept that writes after the backup point are lost; announce downtime.
```

Never: edit an applied migration file, delete/edit `schema_migrations` rows to
"retry", run `db-migrate.mjs` (Preview runner) against Main, or drop legacy
tables/columns in the same release that stops using them.

## 5. Restore steps

### From the Neon backup branch (preferred)

1. In Neon, restore Main from the `prod-backup-...` branch (or promote the
   backup branch and repoint the app), following Neon's restore flow.
2. Confirm `DATABASE_URL` used by the Worker points at the restored branch.
3. Verify: `node scripts/migrate-production.mjs status` (with
   `MIGRATION_TARGET=production`, read-only), row counts for workspaces/bots/
   reservations, then app smoke tests.
4. Redeploy the Worker version that matches the restored schema.

### From the pg_dump file (into a fresh branch first, never over Main directly)

```bash
# Create an empty Neon branch restore-test-YYYY-MM-DD; use its owner URL.
export DATABASE_URL='postgresql://...'   # restore branch, owner role, direct endpoint
pg_restore --list ~/hira-db-backups/telegram_saas-production-YYYYMMDD-HHMMSS.dump | head
sha256sum -c ~/hira-db-backups/telegram_saas-production-YYYYMMDD-HHMMSS.dump.sha256
pg_restore --exit-on-error --no-owner --dbname="$DATABASE_URL" \
  ~/hira-db-backups/telegram_saas-production-YYYYMMDD-HHMMSS.dump
```

Then verify the ledger + counts on that branch; only if it is good, repoint the
Worker `DATABASE_URL` secret to the restored branch and redeploy. (`--no-owner`
avoids role-ownership mismatches on a fresh branch; re-check grants/RLS and the
`app_preview_runtime` revocations after restore, since privileges are part of
the security model.)

## 6. `/api/overview` CPU retest plan (Workers 10 ms cap)

Background: the Inbox CI test hit `503` on `/api/overview`; Cloudflare logs showed
`exceededCpu` at the 10 ms CPU cap. Payload was trimmed (conversations 40→20,
customers 50→20, requests 30→10, last-message preview capped at 500 chars) and
workspace resolution + overview were merged into one RLS-scoped transaction.
Setting `cpu_ms=50` was rejected by Cloudflare (error 100328), so the 10 ms cap
is treated as a hard account limit unless the plan changes.

### How to measure

1. Deploy the optimized build to Preview with production-sized data (rehearsal
   branch data or the largest real workspace shape; an empty workspace proves nothing).
2. Run the CI Inbox test end to end; it must pass `/api/overview` with no 503.
3. Load check: 20 sequential + 5 concurrent authenticated `GET /api/overview`
   requests for the largest workspace, cold and warm.
4. Read CPU per request from Cloudflare Workers logs (`wrangler tail` or the
   dashboard Logs view, `cpuTime` field) — wall time alone is not the metric;
   the cap is CPU time, and time waiting on Neon does not count the same way.
5. Record: request count, errors, `exceededCpu` count, p50/p95/max `cpuTime`.

### Thresholds

- **Pass:** 0 `exceededCpu`, 0 5xx, p95 `cpuTime` ≤ 8 ms (≥20% headroom under
  the 10 ms cap) on production-sized data, cold and warm.
- **Marginal:** no errors but p95 `cpuTime` 8–10 ms, or any single request at
  the cap → trim the endpoint further (smaller payload, fewer queries, cache)
  and retest; do not ship hoping real data is smaller.
- **Fail:** any `exceededCpu`/503, or p95 above 8 ms after reasonable trimming.

### Workers Paid decision

If the endpoint fails or stays marginal after payload/query trimming, the
decision is: buy Workers Paid (check current pricing/limits in the Cloudflare
dashboard before purchasing; paid plans allow configuring a much higher CPU
limit via `cpu_ms`) **or** keep cutting dashboard features to fit 10 ms.
Recommendation: if p95 CPU is within ~2× of the cap with real data, Workers
Paid is the cheaper engineering choice — the dashboard is a core panel, and
every future feature would re-hit this cap. Purchase requires Afshin's explicit
approval; no billing change has been made. After any plan change, set `cpu_ms`
deliberately (e.g. 50) in `wrangler.jsonc`, redeploy Preview, and repeat the
measurement above before production.
