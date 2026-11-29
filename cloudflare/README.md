# Cloudflare Worker preview

This is an isolated preview runtime. Railway remains the production runtime.

## Frontend

`npm ci`, `npm run build`, then `npx wrangler dev`. Static routes are served from Vite's `dist` output with SPA fallback.

## Neon / Hyperdrive

The Worker now exposes `GET /api/health/db`, which opens a request-scoped `pg.Client` through the `HYPERDRIVE` binding and runs a read-only `SELECT 1`. It returns 503 when the binding is absent and never returns connection details.

To provision the preview Hyperdrive without printing or pasting the Neon connection string:

1. Keep the rotated, preview-only `CLOUDFLARE_PREVIEW_DATABASE_URL` in your local, git-ignored `.env.local`.
2. Create a Cloudflare API token scoped to this account with **Hyperdrive Write** permission, and store it locally as `CLOUDFLARE_API_TOKEN` in the same `.env.local`. Never paste either value into chat.
3. Pull this branch and run `npm run cloudflare:hyperdrive:create`.
4. The helper calls the Cloudflare API directly, creates `telegram-saas-neon-preview` with caching disabled, and writes the binding ID to local `wrangler.jsonc`. The DB URL and API token are not passed as process arguments or printed.
5. Commit/push only the resulting `wrangler.jsonc` change to this branch, then validate `/api/health/db` in local or Cloudflare preview.

The helper validates the configured hostname against the known Neon **Preview** branch and refuses other database hosts. Never use a Production URL for this binding.

## API runtime adapter

The Worker now dispatches the existing API route handlers through a Web Request/Response compatibility adapter. Database queries use short-lived `pg.Client` connections through Hyperdrive; transaction handlers acquire and release their own client. Better Auth is created per request and uses the Hyperdrive-backed PostgreSQL pool. Runtime secrets are read from Worker bindings through request context, not committed to source.

After the first Preview deployment, configure only the Preview database/auth/storage secrets. In your private `.env.local`, make sure these values are copied from the Railway **Preview** environment (never Production):

- `BETTER_AUTH_SECRET`
- `BOT_TOKEN_ENCRYPTION_KEY` — must exactly match the existing Preview key; never rotate it
- `NEON_S3_ACCESS_KEY_ID`, `NEON_S3_SECRET_ACCESS_KEY`, `NEON_S3_BUCKET`, `NEON_S3_ENDPOINT`, `NEON_S3_REGION`

The helper deliberately does not upload management-bot credentials, customer bot tokens, CRON credentials, or super-admin IDs. Webhook-related secrets can be added later after an isolated test-bot plan is in place. It also forces `ALLOW_PREVIEW_TELEGRAM_WEBHOOK=false`.

Use two separate least-privilege tokens in `.env.local`, both scoped to this account only: `CLOUDFLARE_API_TOKEN` with **Hyperdrive Write** (already used to create the Hyperdrive config), and `CLOUDFLARE_WORKERS_API_TOKEN` with **Workers Scripts Write** for deploying the Worker and uploading its secrets. The deployment helper reads the second token locally without echoing it and runs pinned Wrangler 4.169.1. No DNS, Zone, or account-admin permissions are needed. Then run:

```cmd
npm run cloudflare:preview:deploy
npm run cloudflare:preview:secrets
```

The secret sync helper reads values locally, uploads them through Cloudflare's bulk-secret API, and prints only the number of names uploaded. Never paste secrets into chat or commit `.env.local`. Preview Worker URLs are public unless you add an access control policy.

## Still not validated

- Real Hyperdrive database connectivity from a deployed Worker.
- Better Auth cookies/session flows and admin plugin behavior in Workers.
- Neon S3 Object Storage read/write/delete from Workers.
- Telegram webhook and media round trips through Workers.
- Production routes, domains, secrets, and webhooks.

Do not deploy this scaffold as the production app. Vercel fallback and Railway production remain untouched.
