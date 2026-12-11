# Database migrations

The Preview schema baseline is stored in `db/schema/preview-baseline-2026-12-09.sql`.
It is a schema-only snapshot, not a migration to replay against an existing database.
It was applied to an empty Neon test database and its schema signature matched the
Preview source (71 tables, 698 columns, 354 constraints, 198 indexes, 2 functions,
1 trigger, 2 sequences, 2 enum types, 1 extension).

## Safety model

- The runner is Preview-only. It requires `DB_TARGET=preview` and a
  `DATABASE_URL` for `telegram_saas` connected as `telegram_saas_owner`.
- It refuses Main/Production and does not run during Worker deployment.
- `apply-baseline` is only for an empty database.
- For an existing database, run `verify-baseline` first, then
  `mark-baseline`. The latter records history only; it does not apply schema DDL.
- New incremental migrations start at `0011_*.sql` in `db/migrations/`.
  Historical `0002`–`0010` files and the date-stamped `migrations/` directory
  are retained for audit but are not replayed by this runner.
- Each incremental migration is applied in a transaction and recorded with a
  SHA-256 checksum. Editing an already-applied migration is rejected.
- The runner uses a PostgreSQL advisory lock to prevent concurrent migration runs.

## Commands

```bash
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- verify-baseline
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- mark-baseline
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- status
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- apply
```

For a clean, empty database only:

```bash
DB_TARGET=preview DATABASE_URL="$DATABASE_URL" npm run db:migrate -- apply-baseline
```

Do not point this runner at Production. Do not execute the baseline snapshot on
an existing Preview database; record it with `mark-baseline` after verification.


## 0011 — Row-Level Security on Preview

- Migration `0011_row_level_security.sql` installs request-context helpers and enables RLS on tenant, channel, bot, CRM, order, reservation, customer-portal, storefront, subscription, trial, notification, management, and audit tables.
- The Worker sets transaction-local `app.*` context and switches each request transaction to `app_preview_runtime`, a role without `BYPASSRLS`. Context fields include the authenticated user/super-admin role, verified channel webhook secret hash, Meta-verified Instagram account, storefront slug/phone/customer session, customer portal token, and management webhook/token identity.
- Public storefront policies permit public business presentation and narrowly scoped OTP/session/request/order creation. A verified visitor token is restricted to its exact channel conversation/contact pair; it does not grant anonymous access to CRM, AI settings, knowledge documents, or other private workspace records. Management notifications can resolve only the workspace owner’s management account from an accessible workspace.
- Operators may perform operational writes (conversations, orders, reservations, CRM/follow-up and usage records) while manager-only configuration and subscription controls remain restricted.
- Better Auth's `user`, `session`, `account`, and `verification` tables remain outside RLS because sign-in and session resolution happen before an authenticated request context exists; they remain server-only through the Worker.
- This migration must be applied only after the branch's Worker context code is deployed. Do not run it on Neon Main or Production. Validate owner/operator/viewer isolation, public storefront, webhook verification, customer tokens, management bot, and Super Admin before accepting the phase.

## 0015 — Workers AI token usage

- Adds `prompt_tokens` and `completion_tokens` counters to the daily workspace AI usage table.
- Adds the same token fields to AI usage events so individual runtime and playground model calls can be audited.
- The Worker records token counts returned by the Workers AI binding; confidence fallback previews do not call the model and therefore do not create token usage.
- Apply this additive migration on Neon Preview only before deploying the matching Worker. Do not apply it to Neon Main or Production as part of this phase.


## 0016 — Legacy Telegram Inbox replies

- Adds RLS insert/update policies for operator-originated outbound rows in the legacy `messages` table.
- Allows `inbox.reply` to update only legacy conversation delivery state (`last_message_at`, `unread_count`, `updated_at`); assignment and status remain governed by `inbox.assign`.
- Adds a trigger that restricts updates to legacy outbound operator messages and delivery-related columns.
- The Worker sends only when an active Telegram `channel_accounts` credential matches the legacy bot's Telegram ID in the same workspace. Conversations without that mapping remain read-only until the bot is connected with the same token.
- Apply on Neon Preview only. Do not apply on Neon Main or Production.


### Preview Telegram send verification

- `npm run test:preview:telegram-send` performs one idempotent reply from the Preview Inbox to the designated owner test chat only.
- Before sending, the script verifies the exact legacy conversation, Telegram username, chat ID, bot display name, active account mapping, and owner reply permission.
- The fixed idempotency key prevents repeated CI pushes from sending duplicate test messages. Production URLs are rejected.


## 0017 — Legacy Inbox sender type alignment

- Aligns the legacy `messages` insert/update RLS policies and update trigger with the existing `messages.sender_type` constraint.
- Legacy owner/operator replies are stored as `sender_type='bot_owner'`; the channel Inbox continues using its own sender-type vocabulary.
- Apply on Neon Preview only. Do not apply on Neon Main or Production.
