# Cloudflare Production Cutover Runbook

## Current deployment target

- Cloudflare Worker: `telegram-bot-saas`
- Git branch: `cloudflare-production-prep` (based on the current `production` branch)
- Worker config: `wrangler.production.jsonc`
- Production Postgres: Neon project `telegram-bot-saas`, branch `main` (`br-empty-truth-bhpa13hm`), database `telegram_saas`
- Production object storage: Neon Storage on the same production branch, bucket `menu-assets`
- Current Railway Production remains authoritative until the cutover is explicitly completed.

Do not bind the Production Worker to the `cloudflare-preview` Neon branch. Preview has its own branch and Hyperdrive config.

## What is already prepared

- Added the Cloudflare Worker entrypoint and request adapter to a branch based on the live Production code, without merging the divergent migration branch.
- Added request-scoped PostgreSQL access through Hyperdrive and request-scoped Better Auth construction.
- Added Cloudflare runtime environment support for bot-token encryption, auth, object storage, webhook setup, and cron handler code.
- Added a separate Production Wrangler config. It deliberately has no Hyperdrive binding yet, so it cannot accidentally read or write the Production database.
- CI passes: Worker tests, TypeScript/Vite build, and Wrangler Production-config dry run.
- Neon Production and Cloudflare Preview schemas were compared: both have 29 public tables, 245 columns, and the same schema hash. This verifies schema parity, not data parity.
- Cloudflare Preview is deployed separately and points to its dedicated Neon branch. Railway Production and its Telegram webhooks remain unchanged.

## Production bindings and secrets required

### Non-secret Worker variables

- `DEPLOY_ENV=production`
- `APP_URL=<final Cloudflare Production URL>`
- `BETTER_AUTH_URL=<same final Cloudflare Production URL>`
- `MANAGEMENT_BOT_USERNAME=<existing central bot username>`

### Secret bindings

Transfer from the current Railway Production service through an approved secret-management path. Never commit these values or print them in logs.

- `BETTER_AUTH_SECRET`
- `BOT_TOKEN_ENCRYPTION_KEY` — must remain byte-for-byte identical to Railway Production; do not rotate.
- `CRON_SECRET`
- `MANAGEMENT_BOT_TOKEN`
- `MANAGEMENT_BOT_WEBHOOK_SECRET`
- `NEON_S3_ACCESS_KEY_ID`
- `NEON_S3_SECRET_ACCESS_KEY`
- `NEON_S3_ENDPOINT`
- `NEON_S3_REGION`
- `NEON_S3_BUCKET` (expected: `menu-assets`)

Do not set `DATABASE_URL` as a Worker secret. Bind a dedicated Hyperdrive config targeting the Neon Production `main` branch and let the adapter consume `env.HYPERDRIVE.connectionString`.

## Cutover order

1. Create a dedicated Hyperdrive config for Neon Production `main`, with caching disabled; bind it as `HYPERDRIVE`.
2. Install the non-secret variables and required secret bindings. Verify the encryption key is identical to Railway's.
3. Deploy the Worker to its workers.dev URL first; do not move the production domain or Telegram webhooks yet.
4. Verify `/healthz`, protected login/session flows, a read-only database query, Super Admin access, bot listing, and object-storage upload/read/delete using a disposable test object.
5. Verify the central management bot identity and current webhook with Telegram `getMe` and `getWebhookInfo`; only then switch its webhook.
6. Move visitor-bot webhooks only after a controlled migration routine verifies each bot's current webhook host is the known Railway Production host. Preserve pending updates and do not drop them.
7. Verify inbound visitor updates, menu navigation, media/banner delivery, manager replies, and webhook status.
8. Move the public domain/DNS only after the Worker and all critical paths pass. Keep Railway available for immediate rollback.
9. Confirm cron/reminder scheduling. Railway's Production service currently has no Railway cron schedule; do not invent a new reminder time or run a second scheduler until the existing external schedule is identified.
10. Monitor errors and database/storage operations, then decide when Railway can be retired. Do not delete it during the initial cutover window.

## Current blockers

- The connected Railway integration redacts Production variable values, and the secure tool boundary does not permit transferring secret material directly into Cloudflare. The values must be installed via an approved secret-management path.
- Production Hyperdrive has not been created or bound. The existing Preview Hyperdrive must not be reused.
- No live Worker-to-Neon Production query, auth round-trip, Storage operation, central-bot webhook, or visitor-bot webhook migration has been performed.
- The Production Worker build configuration and public domain have not been switched.
