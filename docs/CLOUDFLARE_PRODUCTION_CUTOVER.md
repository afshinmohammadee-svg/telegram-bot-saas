# Cloudflare Production Runtime Status and Cutover Runbook

## Current deployment target

- Cloudflare Worker: `telegram-bot-saas`
- Preparation branch: `cloudflare-production-prep`, based on Production commit `47650f0a02207968c3a249ffbfff5d8dbcf01a1a`
- Production Worker URL: `https://telegram-bot-saas.afshin-mohammadee.workers.dev`
- Production Neon database: project `telegram-bot-saas`, branch `main` (`br-empty-truth-bhpa13hm`), database `telegram_saas`
- Production object storage: Neon Storage bucket `menu-assets`
- Railway Production remains the primary/rollback service until an explicit final cutover.

## Verified current state (2026-12-02)

- Cloudflare Worker deployment is active with 100% of Worker traffic on version 29 (`36edeecf-5e9a-4b73-9e57-aada7650fe4e`).
- The latest cleanup commit `42e182870007ae109757a8bbf8d833b1de329bb5` removed the temporary Storage smoke-test route and file. Cloudflare Build and Deploy completed successfully.
- Duplicate Cloudflare build configuration was removed; one canonical Production build trigger remains. Documentation-only changes under `docs/**` are excluded from Worker deployments to avoid unnecessary production releases.
- GitHub Actions run 30 passed: Worker tests, TypeScript/Vite build, and Wrangler Production-config dry run.
- Worker `APP_URL` and `BETTER_AUTH_URL` both use the canonical hyphenated `afshin-mohammadee.workers.dev` hostname.
- Worker `DEPLOY_ENV` is `production`.
- `HYPERDRIVE` is bound to the dedicated Production config `6a34e75a2fc84c02ada2d3c2f767d927`, targeting Neon Production `main`; caching is disabled. Do not replace it with the Preview Hyperdrive.
- Required auth, Telegram, encryption, and Neon Storage secret bindings are present (values must never be logged or committed). The existing `BOT_TOKEN_ENCRYPTION_KEY` was preserved; it was not rotated.
- Non-secret Neon Storage variables are configured: endpoint, region `eu-central-1`, bucket `menu-assets`.
- The user confirmed successful login and loading of existing data, Super Admin panel data, bot listing/details, and the disposable Storage write/read/delete test.
- The user previously confirmed both Worker health endpoints returned OK: `/healthz` and `/api/health/db`.
- The temporary endpoint `/api/admin/storage-smoke-test` is removed from the deployed source. Do not re-add it outside a controlled test.

## Remaining cutover gates

- The central management-bot panel can read bot identity and webhook information, but a live end-to-end Telegram message test on the Cloudflare Worker has not been confirmed.
- The central management bot webhook has NOT been moved. Production POST configuration is intentionally blocked in `api/admin/management-bot.ts`.
- Visitor-bot webhooks have NOT been migrated. Their current webhook hosts and per-bot delivery must be inventoried and verified before any change.
- Public domain/DNS has NOT been moved to Cloudflare.
- The existing reminder/cron scheduler has not been identified. Railway has no configured cron schedule; do not create a duplicate scheduler.

## Safe cutover sequence

1. Keep Railway Production online and available for rollback.
2. Run an end-to-end Telegram management-bot test against Cloudflare: verify `getMe`, inspect `getWebhookInfo`, and test message processing without changing the existing webhook.
3. Identify the existing external reminder scheduler and verify no duplicate execution will occur.
4. Inventory visitor-bot webhook destinations and pending updates. Design a controlled migration that preserves pending updates; do not drop them.
5. Only after the above checks, explicitly authorize and perform the central and visitor-bot webhook migration.
6. Verify inbound messages, menu navigation, media/banner delivery, customer replies, and webhook status.
7. Only after critical paths pass, move the public domain/DNS. Keep Railway available during the initial observation/rollback window.
8. Retire Railway only after sustained successful operation and an explicit decision.

## Environment separation and safety

- Cloudflare Production Worker uses only the dedicated Neon Production Hyperdrive ID above.
- Cloudflare Preview must use its own Worker and dedicated Preview Hyperdrive; never point it at Production.
- Never rotate `BOT_TOKEN_ENCRYPTION_KEY`.
- Do not expose secret values in chat, logs, commits, or documentation.
- Do not change production database credentials as part of this runbook.
- Do not switch DNS or Telegram webhooks as an incidental side effect of code deployment.
