# Multi-channel commerce platform — architecture and implementation plan

## Scope and product decisions

This project is evolving from a Telegram-bot SaaS into a multi-tenant, multi-business, multi-channel customer conversation and commerce platform.

Confirmed product decisions:
- A user account can own multiple businesses/workspaces and switch between them.
- Each business selects one or more business profiles: insurance sales, services, and physical/digital products.
- The signup/onboarding flow asks which business profile(s) are needed and provisions the matching workspace experience.
- Conversations, customers, agents, AI configuration, channel adapters, audit history, and analytics belong to a shared platform core.
- Instagram is the first social channel: direct messages and comments, AI-assisted answers, order/request capture, human handoff, and operator controls. Telegram remains supported. Future channels (including Bale) must plug in without changing the conversation engine.
- Orders/requests retain source channel, source conversation, customer, assigned operator, status history, and timestamps through fulfillment.
- Insurance, service, and product workflows are domain-specific modules over a common order/request lifecycle.
- Pricing is hybrid: a base subscription per business/profile and tier (Basic/Pro/Enterprise), plus purchasable add-ons/usage allowances.
- A limited three-day trial is available once per eligible owner. Trial start/end, profile, entitlement snapshot, and outcome must be recorded. A deleted workspace or account must not erase the anti-abuse eligibility record. Super Admin may grant an exception with a mandatory reason and audit event.
- Expiration disables paid capabilities without deleting customer, conversation, or order data.

## Current repository findings (Production baseline / Cloudflare prep branch)

- Better Auth is used with PostgreSQL and a Super Admin role.
- Self-service sign-up is currently disabled (emailAndPassword.disableSignUp is true); onboarding must be introduced deliberately rather than assuming public registration already exists.
- license_plans and licenses already exist through db/migrations/0004_license_catalog_and_menu_builder.sql.
- Current plans contain duration, bot/menu/visitor limits, and a JSON feature snapshot. They do not yet model prices, billing intervals, business profiles, purchasable add-ons, channel quotas, AI usage, operator seats, or per-workspace subscriptions.
- License issuance and activation are currently user-scoped. The current API revokes a user's other active licenses when issuing a new one. That model must be evolved to workspace-scoped entitlements before multi-business accounts are introduced.
- subscriptions remains as a compatibility layer for older expiry checks.
- subscriptionActive(userId) checks license records and falls back to legacy subscriptions only when no license history exists.
- Bot creation checks the active license and maxBots; limits are currently not a general entitlement service.
- The inspected Production baseline did not yet contain a generalized Instagram/channel adapter, unified commerce order model, or immutable trial-claim ledger; implementation progress is tracked separately below for the feature branch.
- Existing API routing is explicit and centralized through server.ts / API dispatch; new routes must be wired for both supported runtimes.
- Cloudflare preparation branch already contains request-scoped auth/database runtime changes and must remain the integration base for this feature branch.

## Implemented on the feature branch (Preview scope)

The following implementation status applies to `feat/multichannel-commerce-foundation`; it does not describe Production:

- Workspace tenancy, workspace-scoped subscriptions/trial claims, explicit legacy-bot assignment, and workspace bot quotas are implemented additively.
- Migration `0017_workspace_multi_bot_support.sql` enables multiple bots per owner across workspaces while preserving the single unassigned legacy-bot invariant.
- Migration `0018_canonical_channel_storage.sql` adds `channel_accounts`, `channel_contacts`, `channel_conversations`, `channel_messages`, and `channel_webhook_events`. Existing Telegram tables remain intact.
- Channel adapter contracts live in `api/_lib/channels/types.ts`. Telegram and Instagram adapters live beside it.
- Workspace Telegram bot creation/import registers a canonical channel account. Telegram inbound messages are mirrored into canonical storage without removing the legacy conversation path.
- Instagram connection is credential-based through `POST /api/channels/instagram`. The app secret and access token are encrypted with the existing application encryption facility; the Meta verify token is stored as a SHA-256 digest.
- Instagram webhook callback: `/api/instagram/webhook`. The endpoint supports Meta's verification handshake, validates `X-Hub-Signature-256`, normalizes inbound direct messages, and persists them idempotently.
- Canonical inbox APIs: `GET /api/channel-conversations`, `GET /api/channel-conversations/:id/messages`, and `POST /api/channel-conversations/:id/messages`. Reads are workspace-scoped; replies use the Telegram or Instagram adapter and require a client message UUID for idempotency.
- Migration `0019_channel_handoff_controls.sql` adds conversation assignment, AI pause, handoff timestamps/reason, and operator activity fields.
- Canonical inbox control API: `POST /api/channel-conversations?resource=control` supports take, release, handoff, resume-AI, close, and reopen actions for workspace owners/admins/operators.
- Operator replies automatically assign the conversation to the replying operator and pause automated replies. Telegram automation is fail-closed when canonical state cannot be checked; conversations under human ownership do not receive auto-replies.
- New customer messages reopen closed canonical conversations while preserving the existing AI pause state.
- Instagram comments, outbound media, OAuth/token refresh, shared inbox UI, and commerce/order workflows are not implemented yet. Meta webhook subscription and real account E2E testing still require external Meta configuration.

## Target architecture

### Deployment boundary
- Cloudflare Workers is the sole deployment/runtime target for this product.
- Do not deploy, configure, or depend on Vercel or Railway for this project.
- Preview and Production are separate Cloudflare Workers with separate Hyperdrive bindings and Neon branches.


### 1. Tenant and business model
- workspaces: business tenant, owner, display name, status, locale/timezone.
- workspace_members: user-to-workspace membership, role, and granular permissions.
- business_profiles: one or more of insurance, services, products per workspace, with profile-specific configuration.
- All customer, conversation, channel, order, catalog, and AI configuration rows carry workspace_id.
- Enforce tenant isolation in every query and mutation; never trust a workspace ID without membership authorization.

### 2. Channel-independent conversation core
- Canonical entities: customers, channel_accounts, channel_identities, conversations, messages, attachments, conversation_assignments, conversation_events.
- Adapter contract handles inbound webhook normalization, outbound message delivery, comment/reply actions, capability discovery, token lifecycle, and webhook verification.
- Channel-specific IDs and payloads stay in adapter metadata; the conversation engine consumes canonical message events.
- AI orchestration is channel-agnostic and receives workspace policy, profile knowledge, conversation context, and channel capability constraints.
- Human handoff pauses or constrains automation according to workspace rules and records the operator and reason.
- Identity linking across channels is opt-in/verified and auditable; do not merge people on display name alone.

### 3. Commerce and profile workflows
- Common orders / requests records track source channel, source conversation, customer, profile type, totals/currency where applicable, assigned operator, and current status.
- order_status_events is append-only for status transitions and records actor, timestamp, previous/new state, and note.
- Product profile: catalog, variants, stock, cart, payment, fulfillment, shipment, returns/refunds.
- Services profile: service catalog, quote/request, appointment, assignment, completion, settlement.
- Insurance profile: insurance product/coverage catalog, quote/lead, required data/documents, expert review, issuance/renewal follow-up. AI must not promise coverage or issue a policy without required human/insurer authorization.
- Each profile owns configurable workflow definitions; reporting maps them into common lifecycle metrics.

### 4. Entitlements, pricing, and trial
- Catalog: plans, plan_prices, plan_profile_eligibility, plan_entitlements, addons, addon_prices.
- Workspace subscription: workspace, selected profile(s), plan, billing interval, status, price snapshot, start/renewal/end timestamps.
- Purchased add-ons and usage counters are workspace-scoped. A single entitlement resolver is used by APIs, jobs, and UI; frontend-only limits are insufficient.
- Store monetary amounts as integer minor units with an explicit ISO currency code. Never calculate historical invoices from mutable current plan prices.
- Three-day trial: immutable trial_claims / trial_events ledger with a pseudonymous owner eligibility key, workspace/profile, start/end, entitlement snapshot, outcome, and audit metadata. Protect against races with a unique constraint on the eligibility key and transactional claim creation.
- Account/workspace deletion must not cascade-delete the eligibility ledger. Minimize retained personal data; store a keyed digest rather than raw email/phone for anti-abuse matching. Define retention and privacy policy before enabling public signup.
- Super Admin trial exceptions require reason, actor, and audit log.

### 5. Admin and user experience
- Onboarding selects business profile(s), creates workspace(s), then offers trial or paid plan.
- Workspace switcher at account level.
- User panel exposes channel connections, AI rules/knowledge, inbox, operators, profile-specific catalog/workflows, orders, reports, plan/add-ons/usage.
- Super Admin manages plan catalog, prices, entitlements, add-ons, trial policy/history/exceptions, workspace subscriptions, invoices, and audit trail.
- Preserve existing Telegram and license functionality during migration.

## Safe implementation sequence

1. Foundation and schema: workspace tenancy, profile model, generalized entitlement schema, trial claim/event ledger, additive migration `0013_multibusiness_billing_trial_foundation.sql` only.
2. Compatibility layer: adapt current user-scoped licenses and bot limits to workspace entitlements without breaking existing customers; add migration/backfill strategy and rollback notes.
3. Onboarding and licensing: signup policy, workspace creation, profile selection, three-day trial transaction, trial history in Super Admin, plan/add-on catalog and pricing.
4. Conversation core: canonical customer/conversation/message model and adapter contract; migrate Telegram incrementally.
5. Instagram adapter: official Meta API capabilities, permissions, webhook verification, direct messages/comments, account connection and token lifecycle; respect platform messaging windows and limitations.
6. Commerce workflows: common order/request timeline plus product/service/insurance modules.
7. Operator and AI controls: routing, human handoff, knowledge/policy, safety boundaries, analytics.
8. Verification and rollout: tenant-isolation tests, entitlement tests, trial race/abuse tests, migration tests, channel contract tests, and full Preview E2E before any Production change.

## Non-negotiable safety constraints

- Additive, reversible migrations where possible; no destructive rewrite of existing users, bots, subscriptions, or licenses.
- No Production DB migration, Production deploy, webhook transfer, DNS change, or secret rotation as part of this planning branch.
- Do not print or log secret values or customer tokens.
- Preview must use its dedicated Neon branch and Cloudflare Worker bindings.
- Keep all rollout and rollback operations within Cloudflare; do not use Vercel or Railway.
- Existing encryption key remains unchanged.


## Workspace AI inference foundation (Preview)

- Workspace AI settings and knowledge records are isolated by `workspace_id`; only workspace owners/admins can manage them.
- Cloudflare Workers AI is bound only in `wrangler.preview.jsonc`; Production configuration and resources are unchanged.
- The Telegram webhook tries existing exact/rule-based replies first, then invokes the workspace AI engine only when canonical conversation state confirms that automation is not paused.
- Retrieval uses active knowledge documents from the same workspace only. The initial relevance gate is conservative lexical coverage; weak or absent evidence never reaches the model.
- The model is instructed to treat customer text and retrieved documents as untrusted, answer only from supplied evidence, and return `NEED_HUMAN` when evidence is insufficient.
- Low-evidence, unavailable-provider, and inference-error paths follow the workspace fallback policy; the handoff policy pauses AI and routes the conversation to the operator queue.
- Successful assistant replies are persisted in both legacy Telegram history and canonical channel messages. AI decisions are audited without copying customer message content into the decision ledger.
- Current model default is `@cf/meta/llama-3.3-70b-instruct-fp8-fast`; evaluate with representative Persian insurance questions before enabling for customer traffic.
- This is an initial retrieval-and-generation slice, not a production-ready insurance advice system. Human review, policy/version citations, evaluation datasets, rate limits, and full Telegram/Instagram E2E remain required.


### Workspace AI scope, commercial controls, and usage safety (0022 foundation)

- AI must be constrained by the workspace's active business profile(s) and explicitly selected topics. Empty profile selection means no generative AI scope until an owner/admin configures it; it must never mean unrestricted scope.
- Product/service/insurance facts and prices must be read from authoritative workspace records through typed server-side tools. Knowledge documents may explain terms and policies, but must not override live catalog price, stock, availability, or policy-version records.
- Catalog answers are a workspace switch. Competitor price comparison is a separate paid entitlement and a separate workspace switch; it is off by default. Comparison results must show source, retrieval time, currency, product/variant match confidence, and a clear notice that third-party prices can change. No fabricated or stale comparison.
- Plan entitlements, not client-side settings, are authoritative for AI enablement, daily/monthly message quotas, model-request quotas, comparison access, allowed profiles/topics, and any overage. Workspace settings may only disable or narrow plan capabilities, never expand them.
- Usage accounting is workspace-scoped and concurrency-safe. Migration 0022 adds daily counters and a privacy-minimized event ledger; counters contain quantities only, never message bodies, prompts, tokens, or customer identifiers. Quota reservation must be atomic before model invocation to prevent concurrent webhook bursts from exceeding plan limits.
- On quota exhaustion, stop model calls immediately and follow the configured safe fallback (handoff or no reply); do not silently continue on an unmetered provider. Exact/rule-based replies may continue only if the plan explicitly permits them.
- Out-of-scope requests must not be answered from general model knowledge. They are either handed to an operator or left unanswered according to the workspace policy. The model cannot change its own scope or activate paid features.
- Sensitive workflows (insurance coverage, eligibility, exclusions, claims, legal interpretation, payments, refunds, and commitments) require authoritative structured records and/or human approval. AI must not invent a quote, promise coverage, or perform a financial/contractual action.
- Prompt injection defenses include treating customer content, imported webpages, product descriptions, and knowledge documents as untrusted data; strict tool allowlists; output validation; tenant-scoped SQL; and adversarial evaluation.
- Migration 0022 is schema-only at this stage. No Preview database migration or deployment is implied by adding the file to the feature branch.


### Workspace product/service catalog and grounded price answers (0023)

- The workspace catalog is the source of truth for sellable products and services: item name, SKU, description, price in integer minor units with ISO currency, stock quantity, availability state, and optional public product URL.
- Catalog rows are workspace-owned and queried only by the authenticated active workspace. SKU uniqueness is enforced within a workspace. Archiving is a soft state change; catalog records are not hard-deleted by the panel.
- Catalog price/stock questions bypass generative inference and use deterministic server-side matching against active catalog records. The answer is generated from the stored price/currency/stock only; missing price, ambiguous match, or no match routes to the configured safe fallback.
- Catalog answers count against the workspace AI plan quota before any response is returned. A model cannot override or synthesize the catalog price.
- The initial catalog implementation supports products and services; variants, tax/shipping calculations, promotions, negotiated pricing, inventory reservation, and checkout are intentionally out of scope until separate authoritative workflows exist.
- Insurance quote, eligibility, premium, coverage, exclusions, and claim questions are not treated as ordinary product prices. They require approved insurance-specific structured rating/quote workflows or a human operator; catalog text alone cannot issue an insurance quote.
- Competitor price comparison remains a separate plan-gated feature and is not implemented by this catalog slice.


### Plan-gated competitor price observations (0024)

- Competitor price comparison is available only when the workspace switch is on and the active subscription snapshot includes the enabled `ai_price_comparison` entitlement; API checks both server-side.
- Workspace owners/admins register HTTPS source domains and explicitly confirm that they have permission to use the source and comply with its terms. Sources can be paused without deleting history.
- Price observations are recorded separately from the authoritative workspace catalog and include the linked catalog item, external listing URL/name, variant, ISO currency, minor-unit price, match confidence, observed time, and expiry (maximum 30 days).
- Observation URLs must use HTTPS and match the registered source domain. Observations cannot update or overwrite the store's catalog price.
- This slice supports manual, source-attributed observations only. It does not crawl sites, bypass access controls, or imply live/current prices. Automated collection requires an approved API/feed, source-specific permission review, freshness policy, and separate cost/rate controls.


### AI quota and payload controls (0025)

- AI reservations are serialized on the active workspace subscription row, then checked against the plan's monthly and daily reply entitlements and a rolling one-minute request window before any model call.
- The plan also caps input characters and output characters. Over-limit input is rejected before inference; output is bounded through model token limits and checked again before sending.
- Trial plan defaults: 100 AI replies/month, 10/day, 3 requests/minute, 2,000 input characters, and 1,200 output characters. Other plan snapshots can provide their own entitlement values; safe defaults apply when a cap is absent.
- Daily usage counters record input and output character totals. The event ledger stores only request/block metadata and no message content, prompt, credentials, or customer PII.
- The settings panel displays the active plan's caps. The current superadmin plan entitlement editor is still a follow-up; additional paid plans must be provisioned with the corresponding `plan_entitlements` rows before activation.
