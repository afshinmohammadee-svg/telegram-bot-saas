# Cloudflare Worker scaffold

This is an isolated, non-production scaffold.

## Current behavior

- `GET /healthz`: returns a Worker health response.
- `GET /` and other non-API paths: served from Vite's `dist` directory through Cloudflare Static Assets with SPA fallback.
- `/api/*`: deliberately returns HTTP 503. No application API or Better Auth route is connected yet.

## Local preview

1. Install the project's existing dependencies with `npm ci`.
2. Build the frontend with `npm run build`.
3. Run Wrangler using `npx wrangler dev`.
4. Check `/healthz` and the frontend. API 503 responses are expected at this stage.

Do not deploy this scaffold to a production route or point any Telegram webhook at it.

## Not configured yet

- Neon connection / Hyperdrive
- Better Auth Worker adapter
- S3-compatible Neon Object Storage access
- Telegram webhook handlers
- Cron Triggers
- Cloudflare secrets and custom domain

The existing Railway server remains the production runtime.
