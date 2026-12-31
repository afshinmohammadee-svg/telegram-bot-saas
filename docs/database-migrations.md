

## 0018 — Read-only defaults for legacy operators

- Replaces `app_has_workspace_permission(uuid,text)` so unversioned operator permission records default to read-only access.
- The default read set is limited to Inbox, customers, CRM, orders, reservations, and storefront requests.
- Explicit version-1 permission records continue to use their saved boolean grants. Owners, admins, and Super Admin retain their intended access.
- Applied only to Neon Preview on 2026-12-11. Do not apply to Neon Main or Production without an explicit approval and matching deployment plan.

## 0019 — Restrict runtime access to migration history

- Revokes all table privileges on `public.schema_migrations` from `app_preview_runtime`.
- The migration ledger is owned by deployment tooling; request handlers do not need to read or mutate it.
- Verified on Neon Preview: Runtime has no SELECT, INSERT, UPDATE, or DELETE privilege on this table.
- Applied only to Neon Preview on 2026-12-11. Do not apply to Neon Main or Production without an explicit approval and matching deployment plan.

## Preview audit status — 2026-12-11

The Neon Preview migration ledger contains the schema baseline and incremental versions 0011–0019. The current Worker deployment uses the Preview-only `app_preview_runtime` role and the current Preview branch. The current schema has RLS enabled on 68 of 73 public tables; the four Better Auth tables and `schema_migrations` are the five intentional non-RLS tables. The current migration runner is Preview-only and does not replay the historical `0002`–`0010` files or the date-stamped `migrations/` directory.


## 0025 — Simultaneous staff and workstation bookings

- Adds `business_reservations.resource_ids` while retaining `resource_id` as the legacy/primary assignment for compatibility.
- Backfills existing reservations from `resource_id` and adds a GIN index for active multi-resource assignments.
- Updates `app_get_booking_resource_conflicts` to return each assigned resource separately, so a single reservation blocks every staff member/workstation it uses.
- Applied to Neon Preview branch `br-twilight-field-bhaplln6` on 2026-12-18; migration ledger version `0025` verified. Do not apply to Neon Main or Production without separate explicit approval.


## 0026 — Monthly usage-based free plan

- Converts the legacy `trial-3d` plan into **رایگان ماهانه** with no subscription end date.
- Sets the initial monthly entitlements to 15 reservations and 15 sales/orders; Super Admin can change either value from the plan editor.
- Existing active free-plan subscriptions are changed to active with `current_period_ends_at = NULL`; legacy expiry timestamps and linked trial claims are extended to 9999 for compatibility.
- Adds indexes used by monthly reservation/order quota checks.
- Applied only to Neon Preview branch `br-twilight-field-bhaplln6` on 2026-12-18; migration ledger version `0026` and checksum verified. Do not apply to Neon Main or Production without separate explicit approval.

## Production runner, backup & rollback

- `scripts/db-migrate.mjs` remains Preview-only (`DB_TARGET=preview`) and must never run against Neon Main/Production.
- Production uses `scripts/migrate-production.mjs` (same `public.schema_migrations` ledger: version, name, SHA-256 checksum, applied_at), gated by `MIGRATION_TARGET=production` plus `--confirm-production` for apply; `npm run db:migrate:dry` is read-only.
- Logical backups: `scripts/db-backup.mjs` (`npm run db:backup`), with Neon branch snapshots as the primary pre-migration backup.
- Full procedure, rollback decision tree, restore steps and the `/api/overview` CPU retest plan: `docs/production-migration-backup-rollback.md`.
