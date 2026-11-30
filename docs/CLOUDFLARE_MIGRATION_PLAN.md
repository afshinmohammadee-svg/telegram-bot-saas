# Cloudflare Migration Preparation

Status: Cloudflare Worker API adapter and request-scoped database/auth wiring have been added to the Preview preparation branch. Build, runtime compatibility, live Hyperdrive, auth, object storage, and Telegram behavior still require local and deployed Preview validation. This branch does not change the Production runtime, database, Telegram webhooks, DNS, Railway, or Vercel.

## Current Production architecture (reviewed from `production`)

- `server.ts` starts a custom Node.js HTTP listener and serves a local `dist` directory. Cloudflare supports many Node APIs (including Buffer, crypto, streams, fs and HTTP modules with compatibility), but a Worker should use the platform `fetch()` entrypoint and Static Assets rather than starting this long-lived listener or relying on a local build directory.
- API routes are dynamically imported from the Node server. Better Auth is mounted with `better-auth/node`.
- `api/_lib/server.ts` uses Node crypto primitives, `pg.Pool`, Node HTTP request/response types, and process environment variables.
- `src/lib/auth.ts` uses Better Auth with a PostgreSQL Pool.
- `api/_lib/object-storage.ts` uses AWS SDK S3 client and Node Buffer for the existing Neon S3-compatible Object Storage.
- Telegram webhook handlers call Telegram using fetch and use PostgreSQL transactions, crypto, Buffer, and object storage.
- License reminders are currently exposed as an HTTP cron endpoint protected by `CRON_SECRET`.

## Compatibility assessment

| Area | Cloudflare Workers compatibility | Required work |
| --- | --- | --- |
| React/Vite frontend | Good | Serve Vite build using Workers Static Assets or an asset binding; remove dependency on local Node filesystem. |
| Custom Node HTTP server | Not a direct fit | Replace the `listen()`-based process with a Worker `fetch()` entrypoint and route dispatcher. Workers now support many Node built-ins, but this does not make the Railway-style long-lived server lifecycle the right Worker entrypoint. |
| API request/response types | Requires adaptation | Replace IncomingMessage/ServerResponse with Web Request/Response or a tested compatibility adapter. |
| PostgreSQL application queries | Feasible | Cloudflare recommends Hyperdrive with `pg@8.16.3` for standard Worker queries. Refactor pool ownership to request-scoped clients and test transaction pooling carefully. |
| Better Auth | Needs a dedicated proof of compatibility | Use the standard Web Request/Response handler, not `better-auth/node`. Better Auth's Cloudflare guide specifically warns against a module-scope open `pg` pool in Workers; evaluate an HTTP-based database adapter for auth while retaining Hyperdrive/`pg` for application queries. Verify cookies, trusted origins, sessions, and admin plugin behavior. |
| Node crypto and Buffer | Adaptable, not drop-in | Use Web Crypto and Uint8Array. Preserve the existing AES-256-GCM encrypted-token wire format exactly; do not rotate the encryption key or rewrite stored ciphertext. |
| Neon Object Storage | Likely retainable, needs runtime test | Verify the existing S3-compatible endpoint with Workers-compatible signing/fetch. Do not move or delete objects. |
| Telegram API | Good | Existing fetch-based calls can be reused after request/response adaptation. Validate webhook response time and retries. |
| Scheduled reminders | Good | Move scheduling to a Cloudflare Cron Trigger only after duplicate-delivery/idempotency tests. |
| Runtime secrets | Good | Configure Worker secrets separately; never commit secrets or print token values. |

## Recommended target architecture

1. Keep Neon Postgres as the system of record. Do not migrate customer rows, licenses, conversations, encrypted bot tokens, or auth data as part of the compute migration. Use Hyperdrive for the app's `pg` queries where appropriate; do not assume Better Auth can share a module-scope Hyperdrive-backed `pg.Pool`.
2. Keep the existing Neon Object Storage bucket and object keys. No bulk file copy is needed unless a later compatibility test proves otherwise.
3. Build a separate Cloudflare Worker entrypoint for HTTP/API and Telegram webhooks, with the Vite frontend served as static assets.
4. Use a Worker-compatible database connection strategy and a Web-API-compatible Better Auth setup.
5. Preserve the current token encryption format and the exact existing encryption key. Validate decrypt compatibility using a non-production test fixture; never expose or copy plaintext bot tokens.
6. Move scheduled reminders to Cron Triggers only after testing idempotency against the existing reminder log.
7. Test on a separate Cloudflare preview deployment and isolated test bot before changing any Production webhook or DNS record.
8. Keep Railway available as rollback until all acceptance checks pass. Keep Vercel unchanged as the existing fallback.

## Mandatory acceptance checks before Production cutover

- Build and typecheck succeed in the Worker runtime.
- Auth sign-in, sign-out, session lookup, admin role checks, and cookie behavior pass.
- Existing encrypted-token test fixtures decrypt identically; no Production key rotation.
- PostgreSQL transaction and concurrency tests pass for visitor messages and webhook deduplication.
- Telegram test bot passes message, callback, media, and manager-reply round trips.
- Banner and menu images can be read/written/deleted through the existing Neon Object Storage without changing object keys.
- Cron reminder idempotency is verified.
- Health, latency, error logging, rate limits, and rollback procedure are documented.
- Production webhook/DNS changes happen only in a separately approved cutover step.

## Explicit non-goals of this preparation branch

- No Production database writes or migrations.
- No copying, decrypting, displaying, or rotating customer bot tokens.
- No Railway variable changes, deployment, stop, or deletion.
- No Vercel changes.
- No Telegram webhook changes.
- No DNS/domain changes.


## Local scaffold validation (reported 2026-11-29)

The repository owner ran the following checks locally on `infra/cloudflare-migration-prep`:

- `npm ci`: completed; npm reported zero vulnerabilities. Two dependency install scripts (`esbuild`) were blocked by npm's install-script approval policy; the subsequent Vite build nevertheless completed.
- `npm run build`: passed (`tsc -b && vite build`).
- `npm run test:cloudflare-worker`: 4 tests passed, 0 failed.
- `wrangler dev`: started at `http://127.0.0.1:8787`.
- `GET /healthz`: HTTP 200 and scaffold health JSON.
- `GET /`: HTTP 200 and the Persian Vite application HTML.
- `GET /api/health`: HTTP 503, intentionally fail-closed because API support is not implemented.

These checks validate only the scaffold, static asset delivery, and fail-closed behavior. They do not validate API routes, authentication, PostgreSQL, Neon Object Storage, Telegram webhooks, or production readiness.

## Implementation blockers confirmed by source audit

- The existing API handlers expect Node `IncomingMessage`/`ServerResponse` and are dispatched by the `server.ts` listener. A Worker-native request/response adapter and route dispatcher are still required.
- Shared database helpers create a `pg.Pool` from `process.env.DATABASE_URL` at module scope. Worker request-scoped Hyperdrive integration must be designed and tested before these helpers can be reused.
- Better Auth is currently initialized in `src/lib/auth.ts` with a module-scope PostgreSQL Pool and is mounted through `better-auth/node`. It needs a separately validated Worker-compatible handler and database adapter.
- Token encryption currently uses Node crypto and Buffer. The Worker implementation must preserve the exact v1 AES-256-GCM serialization and key derivation; production keys and ciphertext must not be changed.
- Neon Object Storage currently uses the AWS S3 SDK and Buffer. Its signing/runtime compatibility must be proven in a Worker before image routes are enabled.

## Updated platform findings (2026-11-29)

- Cloudflare's Node.js compatibility has expanded: for compatibility dates on/after 2026-08-04, Node.js compatibility is enabled by default. Buffer, crypto, streams, fs, HTTP and other APIs have varying levels of support. This reduces low-level porting work but does not remove the need for a Worker `fetch()` entrypoint.
- Cloudflare Hyperdrive officially recommends `node-postgres` (`pg`) and lists `pg@8.16.3` as the minimum supported version. The current repository already uses `pg@8.16.3`, so application queries are a promising fit.
- Better Auth's current Cloudflare guide explicitly says not to keep a module-scope database client with open connections (including `pg`/Hyperdrive) across Worker requests. It recommends using a driver that queries over HTTP for auth. This is a key design split: Hyperdrive for ordinary app SQL; an HTTP-based adapter for Better Auth, subject to schema/behavior compatibility tests.
- Cloudflare Static Assets are the preferred way to serve the built React/Vite frontend alongside the Worker.
- Cloudflare Cron Triggers can replace the existing HTTP cron invocation after idempotency is verified.

References:
- Cloudflare Node.js compatibility: https://developers.cloudflare.com/workers/runtime-apis/nodejs/
- Cloudflare Hyperdrive PostgreSQL: https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/
- Cloudflare Static Assets: https://developers.cloudflare.com/workers/static-assets/
- Cloudflare Cron Triggers: https://developers.cloudflare.com/workers/configuration/cron-triggers/
- Better Auth Cloudflare guide: https://better-auth.com/docs/guides/cloudflare


## Current implementation state (2026-11-29)

- Added a Worker API adapter that dispatches the existing dashboard, bot, conversation, admin, Telegram webhook, image-upload, and reminder handlers through Web Request/Response.
- Added request-scoped runtime context for Worker bindings and secrets. API code reads runtime settings from that context instead of assuming Worker bindings exist in process.env.
- Replaced the shared application pg.Pool with short-lived node-postgres clients for individual queries and dedicated clients for transaction blocks. Hyperdrive manages the origin connection pool.
- Converted Better Auth setup into a factory so the Worker can create and close its database pool per request; the Node HTTP server also creates auth per request. The CLI admin creation command now uses a dedicated config entrypoint.
- These are integration changes, not yet validated. Run the Worker test suite and TypeScript/Vite build before any remote deployment. In particular, verify Better Auth's Worker handler, AWS S3 SDK runtime compatibility, session cookies, and transaction behavior.


## Automated validation result (2026-11-29)

GitHub Actions passed on the current Preview-preparation branch:

- `npm run test:cloudflare-worker`: 6 tests passed.
- `npm run build`: TypeScript and Vite build passed.
- `node --check scripts/sync-cloudflare-preview-secrets.mjs`: passed.
- `npx --yes wrangler@latest deploy --dry-run`: passed; Wrangler bundled the Worker and confirmed the `HYPERDRIVE` and `ASSETS` bindings.

This confirms compile/package readiness only. A real Cloudflare Preview deployment and live Neon connection check are still outstanding, as are Better Auth session, Neon Object Storage, and isolated Telegram test-bot checks.

## Cloudflare Preview infrastructure provisioned (2026-11-30)

- Created Neon branch `cloudflare-preview` (`br-twilight-field-bhaplln6`) from the existing Preview branch `feat-license-customer-menu-architecture`, not from Production `main`.
- Confirmed database `telegram_saas`, PostgreSQL 16.16, 29 public tables, and the private `menu-assets` bucket.
- Created a dedicated Hyperdrive configuration `telegram-saas-cloudflare-preview` (`f2a567255fac4d77bd842ac369c0c642`) with caching disabled and a five-connection origin limit. It targets only the new Neon branch.
- Updated the Cloudflare Preview Worker `telegram-bot-saas-cloudflare-preview` HYPERDRIVE binding to that dedicated configuration. Existing non-database bindings and secret names were preserved.
- Updated `wrangler.jsonc` on this branch to use the new Hyperdrive ID.
- GitHub Actions run 46516446852 passed: Worker tests, TypeScript/Vite build, deployment-helper syntax checks, and Wrangler dry-run all succeeded.
- The deployed Worker has not yet been re-uploaded from this commit. Its latest observed code version predates this Hyperdrive reconfiguration; the API health endpoint could not be externally reached from the current validation tools.
- A branch-scoped Neon Storage credential was issued for this branch. Its secret material has not been installed in Cloudflare; do not assume the previous Preview storage credential can access this child branch.
- The Worker currently has no dedicated management-bot credentials or super-admin Telegram ID binding. Do not point the real central management bot or any customer visitor bot at this Preview Worker. Use isolated Telegram test bots before webhook testing.
- No Production DB, Railway deployment, production Worker, DNS, customer webhook, or existing customer token was changed.

## Deployment automation and Telegram isolation (2026-11-30)

- Connected the Cloudflare Preview Worker build configuration to this GitHub repository and changed its watched branch from `main` to `infra/cloudflare-migration-prep`. The deploy command targets only the Preview Worker name in `wrangler.jsonc`; Production Worker build configuration remains on its original branch and is untouched.
- Disabled Cloudflare-generated per-PR Worker previews for this Preview Worker and narrowed build path filters to application/runtime files to avoid unnecessary builds.
- Cloudflare's push-triggered build for commit `23ce9c3b8ffbfbce43124f24ba3e128a52ba40e3` was queued at the time of this update; verify its final result before considering the latest Worker source deployed.
- Updated the bot creation and webhook-reconnect guards so `DEPLOY_ENV=cloudflare-preview` is treated as Preview. The existing `ALLOW_PREVIEW_TELEGRAM_WEBHOOK=false` secret therefore blocks visitor-bot webhook registration until a dedicated test bot is deliberately enabled.
- Updated management-bot setup/admin routes to recognize Cloudflare Preview and require the same explicit opt-in before changing a management webhook. Production is not allowed through these Preview-only endpoints.
- GitHub Actions validation passed after these changes: Worker unit tests, TypeScript/Vite build, helper syntax checks, and Wrangler dry-run.
- The separate Cloudflare Worker named `telegram-bot-saas` is not the Preview Worker: its current settings show no application bindings, and its build configuration watches GitHub `main`. Do not treat it as production-ready or change it until the Preview acceptance checks pass and a dedicated Production config is prepared.

## Latest Preview deployment result (2026-11-30)

- Cloudflare Workers Builds completed successfully for commit `23ce9c3b8ffbfbce43124f24ba3e128a52ba40e3`; the build ran `npm run build` and `npx wrangler deploy`, then deployed 100% traffic to the Preview Worker.
- The deployed version includes the updated Preview-only Telegram webhook guards and the isolated Neon Hyperdrive binding. Cloudflare settings confirm all previously configured secret bindings remain present.
- The Preview Worker's Neon Storage endpoint was changed from the parent Preview branch endpoint to the new `cloudflare-preview` branch endpoint, preventing image operations from writing to the parent branch.
- A storage credential scoped to the new branch exists, but its access-key/secret pair is not installed in the Worker. Until those two values are configured, Neon Object Storage read/write operations are not validated and may fail. Do not re-point the endpoint to the parent branch as a workaround.
- Cloudflare build success confirms compilation and deployment, not live API/database health. External requests to the Worker URL could not be made from the current validation environment; `/api/health/db`, auth, image operations, and Telegram round trips remain to be tested.

## Production branch isolation finding (2026-11-30)

- GitHub comparison shows `infra/cloudflare-migration-prep` and `production` have diverged (89 commits ahead, 3 behind; 26 changed files). Do not merge this branch wholesale into `production`.
- The repository `main` branch is 204 commits behind `production` and has no Worker entrypoint/config. The existing Cloudflare Worker `telegram-bot-saas` currently has no application bindings and its build config watches `main`; it is not a production-ready app runtime.
- The production Worker build configuration, branch, bindings, and secrets remain unchanged. The production Neon branch and Railway runtime remain unchanged.
- Production cutover requires a selective port of the Worker adapter/runtime changes onto a branch based on the actual `production` commit, full validation against the Production schema, then a separate Production Worker build configuration and carefully staged webhook/DNS switch. Do not repoint the existing production build config to the migration branch.
- A Production Hyperdrive config was not created; the attempt to transfer the Production database credential into Cloudflare was blocked by the secure tool boundary. Keep this as a deliberate outstanding step rather than bypassing the boundary.

## Automated post-deploy smoke check (2026-11-30)

- Added `scripts/cloudflare-preview-smoke.mjs`, which calls the deployed Preview Worker from the Cloudflare build runner and checks `/healthz`, `/api/health/db` (live Hyperdrive-to-Neon query), and the static frontend root.
- Wired the smoke script after `wrangler deploy` in the Cloudflare Preview build trigger. This is intentionally a read-only database check and does not create or modify application data.
- GitHub Actions passed for the new smoke script and Worker tests. The first Cloudflare build that includes the smoke step was still initializing at the time of this note; its final status must be checked before declaring live DB connectivity verified.

