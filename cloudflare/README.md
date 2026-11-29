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

## Still intentionally disabled

- Existing application API routes and Better Auth: return 503 until request-scoped DB and Worker-compatible auth adapters are implemented.
- Telegram webhooks, object-storage operations, and scheduled reminders.
- Production routes, domains, secrets, and webhooks.

Do not deploy this scaffold as the production app. Vercel fallback and Railway production remain untouched.
