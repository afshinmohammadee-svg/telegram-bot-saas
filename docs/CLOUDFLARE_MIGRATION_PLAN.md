# Cloudflare Migration Preparation

Status: assessment only. This branch does not change the Production runtime, database, Telegram webhooks, DNS, Railway, or Vercel.

## Current Production architecture (reviewed from `production`)

- `server.ts` is a custom Node.js HTTP server. It uses `node:http`, `node:fs`, `node:path`, `node:url`, Node streams, and a local `dist` directory for SPA delivery.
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
| Custom Node HTTP server | Not a direct fit | Replace `server.ts` with a Worker `fetch()` entrypoint and route dispatcher. |
| API request/response types | Requires adaptation | Replace IncomingMessage/ServerResponse with Web Request/Response or a tested compatibility adapter. |
| PostgreSQL | Feasible, but not with the current Pool lifecycle unchanged | Evaluate Neon serverless driver over HTTP/WebSockets or Cloudflare Hyperdrive. Preserve transactions where required and test concurrent webhook load. |
| Better Auth | Needs a dedicated proof of compatibility | Remove `better-auth/node`; use the supported Web API integration and verify cookies, trusted origins, sessions, and admin plugin behavior. |
| Node crypto and Buffer | Adaptable, not drop-in | Use Web Crypto and Uint8Array. Preserve the existing AES-256-GCM encrypted-token wire format exactly; do not rotate the encryption key or rewrite stored ciphertext. |
| Neon Object Storage | Likely retainable, needs runtime test | Verify the existing S3-compatible endpoint with Workers-compatible signing/fetch. Do not move or delete objects. |
| Telegram API | Good | Existing fetch-based calls can be reused after request/response adaptation. Validate webhook response time and retries. |
| Scheduled reminders | Good | Move scheduling to a Cloudflare Cron Trigger only after duplicate-delivery/idempotency tests. |
| Runtime secrets | Good | Configure Worker secrets separately; never commit secrets or print token values. |

## Recommended target architecture

1. Keep Neon Postgres as the system of record. Do not migrate customer rows, licenses, conversations, encrypted bot tokens, or auth data as part of the compute migration.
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
