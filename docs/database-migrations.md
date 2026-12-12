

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
