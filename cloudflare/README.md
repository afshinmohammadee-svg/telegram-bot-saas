# Cloudflare Worker preview

This is an isolated preview runtime. Railway remains the production runtime.

## Frontend

`npm ci`, `npm run build`, then `npx wrangler dev`. Static routes are served from Vite's `dist` output with SPA fallback.

## Neon / Hyperdrive

The Worker now exposes `GET /api/health/db`, which opens a request-scoped `pg.Client` through the `HYPERDRIVE` binding and runs a read-only `SELECT 1`. It returns 503 when the binding is absent and never returns connection details.

To provision the preview Hyperdrive without printing or pasting the Neon connection string:

1. Keep the preview-only `CLOUDFLARE_PREVIEW_DATABASE_URL` in your local, git-ignored `.env.local` (make sure it points to Neon branch `br-icy-shape-bh6tzhqa`, not Production).
2. Pull this branch and run `npm run cloudflare:hyperdrive:create`.
3. Wrangler creates a separate Cloudflare Hyperdrive config named `telegram-saas-neon-preview` and adds its binding ID to the local `wrangler.jsonc`.
4. Commit/push the resulting `wrangler.jsonc` change to this branch, then validate `/api/health/db` in local or Cloudflare preview.

The helper reads only `CLOUDFLARE_PREVIEW_DATABASE_URL` from `.env.local`; it does not print the value. Use the Neon **preview** branch URL, not Production, for this preview binding.

## Still intentionally disabled

- Existing application API routes and Better Auth: return 503 until request-scoped DB and Worker-compatible auth adapters are implemented.
- Telegram webhooks, object-storage operations, and scheduled reminders.
- Production routes, domains, secrets, and webhooks.

Do not deploy this scaffold as the production app. Vercel fallback and Railway production remain untouched.
