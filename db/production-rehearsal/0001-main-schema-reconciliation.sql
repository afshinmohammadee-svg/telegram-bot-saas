-- Production legacy-schema reconciliation rehearsal.

-- Generated from db/schema/preview-baseline-2026-12-09.sql for the 29-table Neon Main schema.

-- DO NOT run against Main/Production without a separately reviewed deployment plan.

-- This file is intentionally separate from the Preview migration runner.

BEGIN;

DO $$ BEGIN IF current_setting('telegramyar.allow_main_reconciliation', true) IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Set telegramyar.allow_main_reconciliation=true only on an isolated rehearsal branch'; END IF; END $$;

DO $$ BEGIN IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') <> 29 THEN RAISE EXCEPTION 'Unexpected starting schema: expected 29 public tables'; END IF; END $$;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

CREATE SEQUENCE IF NOT EXISTS public.channel_webhook_events_id_seq AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1 NO CYCLE;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_preview_runtime') THEN EXECUTE 'CREATE ROLE app_preview_runtime NOLOGIN'; END IF; END $$;

CREATE TABLE IF NOT EXISTS public.addon_prices (id uuid DEFAULT gen_random_uuid() NOT NULL, addon_id uuid NOT NULL, billing_interval text NOT NULL, currency_code character(3) NOT NULL, amount_minor bigint NOT NULL, is_active boolean DEFAULT true NOT NULL, effective_from timestamp with time zone DEFAULT now() NOT NULL, effective_until timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.addons (id uuid DEFAULT gen_random_uuid() NOT NULL, code text NOT NULL, name text NOT NULL, description text, entitlement_key text NOT NULL, is_active boolean DEFAULT true NOT NULL, configuration jsonb DEFAULT '{}'::jsonb NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.automation_rules (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, name text NOT NULL, trigger_event text NOT NULL, conditions jsonb DEFAULT '[]'::jsonb NOT NULL, actions jsonb DEFAULT '[]'::jsonb NOT NULL, enabled boolean DEFAULT false NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.automation_runs (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, rule_id uuid, trigger_event text NOT NULL, status text DEFAULT 'queued'::text NOT NULL, trigger_payload jsonb DEFAULT '{}'::jsonb NOT NULL, result jsonb DEFAULT '{}'::jsonb NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, finished_at timestamp with time zone);

CREATE TABLE IF NOT EXISTS public.business_orders (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, crm_lead_id uuid, order_number text NOT NULL, customer_name text NOT NULL, customer_phone text DEFAULT ''::text NOT NULL, channel text DEFAULT 'manual'::text NOT NULL, items jsonb DEFAULT '[]'::jsonb NOT NULL, total_amount numeric(18,2) DEFAULT 0 NOT NULL, currency character(3) DEFAULT 'IRR'::bpchar NOT NULL, status text DEFAULT 'new'::text NOT NULL, notes text DEFAULT ''::text NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, conversation_id uuid, customer_id uuid);

CREATE TABLE IF NOT EXISTS public.business_profiles (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, profile_type text NOT NULL, display_name text, configuration jsonb DEFAULT '{}'::jsonb NOT NULL, is_active boolean DEFAULT true NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.business_reservations (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, channel_account_id uuid, conversation_id uuid, channel text NOT NULL, external_customer_id text, customer_name text DEFAULT ''::text NOT NULL, customer_phone text DEFAULT ''::text NOT NULL, service_id text NOT NULL, service_name text NOT NULL, starts_at timestamp with time zone NOT NULL, ends_at timestamp with time zone NOT NULL, status text DEFAULT 'requested'::text NOT NULL, notes text DEFAULT ''::text NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.central_bot_integrations (platform text NOT NULL, encrypted_token text NOT NULL, bot_external_id text, bot_username text, bot_first_name text, webhook_secret_hash text NOT NULL, webhook_url text, status text DEFAULT 'connected'::text NOT NULL, last_error text, connected_at timestamp with time zone DEFAULT now() NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.channel_accounts (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, channel text NOT NULL, external_account_id text NOT NULL, display_name text, credentials_ciphertext text NOT NULL, webhook_secret_hash text, status text DEFAULT 'pending'::text NOT NULL, last_error text, connected_at timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.channel_contacts (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, channel text NOT NULL, external_customer_id text NOT NULL, username text, display_name text, first_name text, last_name text, language_code text, avatar_url text, identity_key text, metadata jsonb DEFAULT '{}'::jsonb NOT NULL, first_seen_at timestamp with time zone DEFAULT now() NOT NULL, last_seen_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.channel_conversations (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, channel_account_id uuid NOT NULL, contact_id uuid NOT NULL, external_conversation_id text NOT NULL, status text DEFAULT 'open'::text NOT NULL, unread_count integer DEFAULT 0 NOT NULL, last_message_at timestamp with time zone, metadata jsonb DEFAULT '{}'::jsonb NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, assigned_to_user_id text, ai_paused boolean DEFAULT false NOT NULL, handoff_requested_at timestamp with time zone, handoff_reason text, last_operator_activity_at timestamp with time zone, assigned_operator_id text);

CREATE TABLE IF NOT EXISTS public.channel_messages (id uuid DEFAULT gen_random_uuid() NOT NULL, conversation_id uuid NOT NULL, external_message_id text NOT NULL, direction text NOT NULL, sender_type text NOT NULL, text_body text, attachments jsonb DEFAULT '[]'::jsonb NOT NULL, metadata jsonb DEFAULT '{}'::jsonb NOT NULL, delivery_status text DEFAULT 'received'::text NOT NULL, error_message text, occurred_at timestamp with time zone, sent_at timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.channel_webhook_events (id bigint DEFAULT nextval('channel_webhook_events_id_seq'::regclass) NOT NULL, channel_account_id uuid NOT NULL, external_event_id text NOT NULL, payload_hash text NOT NULL, received_at timestamp with time zone DEFAULT now() NOT NULL, processed_at timestamp with time zone, processing_error text);

CREATE TABLE IF NOT EXISTS public.crm_leads (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, contact_id uuid, stage text DEFAULT 'new'::text NOT NULL, notes text DEFAULT ''::text NOT NULL, next_followup_at timestamp with time zone, estimated_value numeric(18,2), created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, visitor_id uuid, marketing_consent boolean DEFAULT false NOT NULL, marketing_consent_at timestamp with time zone, marketing_consent_source text DEFAULT ''::text NOT NULL, marketing_consent_revoked_at timestamp with time zone);

CREATE TABLE IF NOT EXISTS public.customer_portal_access (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, crm_lead_id uuid NOT NULL, token_hash text NOT NULL, expires_at timestamp with time zone NOT NULL, revoked_at timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.customer_portal_requests (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, crm_lead_id uuid NOT NULL, request_type text NOT NULL, target_order_id uuid, target_reservation_id uuid, requested_data jsonb DEFAULT '{}'::jsonb NOT NULL, customer_note text DEFAULT ''::text NOT NULL, status text DEFAULT 'pending'::text NOT NULL, resolution_note text DEFAULT ''::text NOT NULL, resolved_by text, resolved_at timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.followup_jobs (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, crm_lead_id uuid NOT NULL, channel_account_id uuid NOT NULL, external_customer_id text NOT NULL, message text NOT NULL, scheduled_at timestamp with time zone NOT NULL, status text DEFAULT 'pending'::text NOT NULL, sent_at timestamp with time zone, failure_reason text DEFAULT ''::text NOT NULL, created_by text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.instagram_oauth_sessions (id uuid DEFAULT gen_random_uuid() NOT NULL, state_hash text NOT NULL, user_id text NOT NULL, workspace_id uuid NOT NULL, status text DEFAULT 'started'::text NOT NULL, credentials_ciphertext text, expires_at timestamp with time zone NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.management_channel_accounts (platform text NOT NULL, external_user_id text NOT NULL, external_chat_id text NOT NULL, user_id text NOT NULL, username text, display_name text, linked_at timestamp with time zone DEFAULT now() NOT NULL, last_seen_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.management_channel_updates (platform text NOT NULL, update_key text NOT NULL, received_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.plan_entitlements (id uuid DEFAULT gen_random_uuid() NOT NULL, plan_id uuid NOT NULL, entitlement_key text NOT NULL, quantity_limit bigint, enabled boolean DEFAULT true NOT NULL, configuration jsonb DEFAULT '{}'::jsonb NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.plan_prices (id uuid DEFAULT gen_random_uuid() NOT NULL, plan_id uuid NOT NULL, billing_interval text NOT NULL, currency_code character(3) NOT NULL, amount_minor bigint NOT NULL, is_active boolean DEFAULT true NOT NULL, effective_from timestamp with time zone DEFAULT now() NOT NULL, effective_until timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.plan_profile_eligibility (plan_id uuid NOT NULL, profile_type text NOT NULL);

CREATE TABLE IF NOT EXISTS public.public_storefront_customer_otps (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, customer_name text NOT NULL, phone text NOT NULL, code_hash text NOT NULL, expires_at timestamp with time zone NOT NULL, attempts integer DEFAULT 0 NOT NULL, consumed_at timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.public_storefront_customer_sessions (id uuid DEFAULT gen_random_uuid() NOT NULL, customer_id uuid NOT NULL, token_hash text NOT NULL, expires_at timestamp with time zone NOT NULL, revoked_at timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.public_storefront_customers (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, customer_name text NOT NULL, phone text NOT NULL, phone_verified_at timestamp with time zone DEFAULT now() NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.public_storefront_requests (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, request_number text NOT NULL, request_type text NOT NULL, item_id text, item_name text NOT NULL, customer_name text NOT NULL, customer_phone text NOT NULL, customer_note text DEFAULT ''::text NOT NULL, preferred_at timestamp with time zone, status text DEFAULT 'new'::text NOT NULL, source text DEFAULT 'web'::text NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, conversation_id uuid, channel_account_id uuid, external_customer_id text, channel text, customer_id uuid);

CREATE TABLE IF NOT EXISTS public.trial_claims (id uuid DEFAULT gen_random_uuid() NOT NULL, owner_eligibility_hash character(64) NOT NULL, workspace_id uuid, owner_user_id text, profile_types text[] NOT NULL, status text DEFAULT 'active'::text NOT NULL, started_at timestamp with time zone DEFAULT now() NOT NULL, ends_at timestamp with time zone DEFAULT (now() + '3 days'::interval) NOT NULL, ended_at timestamp with time zone, entitlement_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL, exception_reason text, exception_granted_by text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.trial_events (id uuid DEFAULT gen_random_uuid() NOT NULL, trial_claim_id uuid NOT NULL, event_type text NOT NULL, actor_user_id text, reason text, metadata jsonb DEFAULT '{}'::jsonb NOT NULL, occurred_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_addons (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, addon_id uuid NOT NULL, status text DEFAULT 'active'::text NOT NULL, quantity integer DEFAULT 1 NOT NULL, billing_interval text NOT NULL, currency_code character(3) NOT NULL, unit_amount_minor bigint NOT NULL, price_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL, starts_at timestamp with time zone DEFAULT now() NOT NULL, ends_at timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_ai_decisions (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, conversation_id uuid, channel text NOT NULL, decision text NOT NULL, reason_code text NOT NULL, model text, prompt_tokens integer, completion_tokens integer, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_ai_settings (workspace_id uuid NOT NULL, enabled boolean DEFAULT false NOT NULL, provider text DEFAULT 'workers_ai'::text NOT NULL, model text DEFAULT '@cf/meta/llama-3.3-70b-instruct-fp8-fast'::text NOT NULL, system_prompt text DEFAULT ''::text NOT NULL, fallback_behavior text DEFAULT 'handoff'::text NOT NULL, confidence_threshold numeric(4,3) DEFAULT 0.750 NOT NULL, updated_by text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, allowed_profile_types text[] DEFAULT ARRAY[]::text[] NOT NULL, allowed_topics text[] DEFAULT ARRAY[]::text[] NOT NULL, catalog_answers_enabled boolean DEFAULT true NOT NULL, price_comparison_enabled boolean DEFAULT false NOT NULL, out_of_scope_behavior text DEFAULT 'handoff'::text NOT NULL, auto_reply_group_messages boolean DEFAULT false NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_ai_usage_daily (workspace_id uuid NOT NULL, usage_date date NOT NULL, inbound_messages integer DEFAULT 0 NOT NULL, model_requests integer DEFAULT 0 NOT NULL, input_characters bigint DEFAULT 0 NOT NULL, output_characters bigint DEFAULT 0 NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_ai_usage_events (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, conversation_id uuid, channel text NOT NULL, usage_date date DEFAULT ((now() AT TIME ZONE 'UTC'::text))::date NOT NULL, event_type text NOT NULL, input_characters integer DEFAULT 0 NOT NULL, output_characters integer DEFAULT 0 NOT NULL, reason_code text, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_catalog_items (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, item_type text NOT NULL, sku text, name text NOT NULL, description text DEFAULT ''::text NOT NULL, price_minor bigint, currency character(3) DEFAULT 'IRR'::bpchar NOT NULL, stock_quantity bigint, availability_status text DEFAULT 'available'::text NOT NULL, public_url text, is_active boolean DEFAULT true NOT NULL, created_by text, updated_by text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_competitor_price_observations (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, catalog_item_id uuid NOT NULL, source_id uuid NOT NULL, external_product_name text NOT NULL, external_product_url text NOT NULL, variant_label text DEFAULT ''::text NOT NULL, price_minor bigint NOT NULL, currency character(3) NOT NULL, match_confidence numeric(4,3) NOT NULL, observed_at timestamp with time zone DEFAULT now() NOT NULL, expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval) NOT NULL, status text DEFAULT 'active'::text NOT NULL, created_by text, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_competitor_sources (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, source_name text NOT NULL, domain text NOT NULL, base_url text NOT NULL, access_method text DEFAULT 'manual'::text NOT NULL, terms_confirmed_at timestamp with time zone NOT NULL, status text DEFAULT 'active'::text NOT NULL, created_by text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_knowledge_documents (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, document_type text DEFAULT 'general'::text NOT NULL, title text NOT NULL, content text NOT NULL, status text DEFAULT 'draft'::text NOT NULL, created_by text, updated_by text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_members (workspace_id uuid NOT NULL, user_id text NOT NULL, role text DEFAULT 'owner'::text NOT NULL, permissions jsonb DEFAULT '{}'::jsonb NOT NULL, invited_by text, joined_at timestamp with time zone DEFAULT now() NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_subscriptions (id uuid DEFAULT gen_random_uuid() NOT NULL, workspace_id uuid NOT NULL, plan_id uuid NOT NULL, status text DEFAULT 'pending'::text NOT NULL, billing_interval text NOT NULL, currency_code character(3), amount_minor bigint, price_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL, entitlement_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL, starts_at timestamp with time zone, current_period_starts_at timestamp with time zone, current_period_ends_at timestamp with time zone, trial_claim_id uuid, created_by text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspace_usage_counters (workspace_id uuid NOT NULL, entitlement_key text NOT NULL, period_start timestamp with time zone NOT NULL, period_end timestamp with time zone NOT NULL, used_quantity bigint DEFAULT 0 NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE IF NOT EXISTS public.workspaces (id uuid DEFAULT gen_random_uuid() NOT NULL, owner_user_id text, name text NOT NULL, slug text NOT NULL, status text DEFAULT 'active'::text NOT NULL, locale text DEFAULT 'fa-IR'::text NOT NULL, timezone text DEFAULT 'Asia/Tehran'::text NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL);

ALTER TABLE public.bots ADD COLUMN IF NOT EXISTS workspace_id uuid;

ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS assigned_operator_id text;

ALTER TABLE public.licenses ADD COLUMN IF NOT EXISTS workspace_id uuid;

ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS workspace_id uuid;

ALTER TABLE public.telegram_link_challenges ADD COLUMN IF NOT EXISTS platform text DEFAULT 'telegram'::text NOT NULL;

ALTER TABLE ONLY public.addon_prices ADD CONSTRAINT addon_prices_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.addons ADD CONSTRAINT addons_code_key UNIQUE (code);

ALTER TABLE ONLY public.addons ADD CONSTRAINT addons_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.automation_rules ADD CONSTRAINT automation_rules_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.automation_runs ADD CONSTRAINT automation_runs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.business_orders ADD CONSTRAINT business_orders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.business_orders ADD CONSTRAINT business_orders_workspace_id_order_number_key UNIQUE (workspace_id, order_number);

ALTER TABLE ONLY public.business_profiles ADD CONSTRAINT business_profiles_id_workspace_id_key UNIQUE (id, workspace_id);

ALTER TABLE ONLY public.business_profiles ADD CONSTRAINT business_profiles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.business_profiles ADD CONSTRAINT business_profiles_workspace_id_profile_type_key UNIQUE (workspace_id, profile_type);

ALTER TABLE ONLY public.business_reservations ADD CONSTRAINT business_reservations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.central_bot_integrations ADD CONSTRAINT central_bot_integrations_pkey PRIMARY KEY (platform);

ALTER TABLE ONLY public.channel_accounts ADD CONSTRAINT channel_accounts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.channel_accounts ADD CONSTRAINT channel_accounts_workspace_id_channel_external_account_id_key UNIQUE (workspace_id, channel, external_account_id);

ALTER TABLE ONLY public.channel_contacts ADD CONSTRAINT channel_contacts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.channel_contacts ADD CONSTRAINT channel_contacts_workspace_id_channel_external_customer_id_key UNIQUE (workspace_id, channel, external_customer_id);

ALTER TABLE ONLY public.channel_conversations ADD CONSTRAINT channel_conversations_channel_account_id_external_conversat_key UNIQUE (channel_account_id, external_conversation_id);

ALTER TABLE ONLY public.channel_conversations ADD CONSTRAINT channel_conversations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.channel_messages ADD CONSTRAINT channel_messages_conversation_id_external_message_id_key UNIQUE (conversation_id, external_message_id);

ALTER TABLE ONLY public.channel_messages ADD CONSTRAINT channel_messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.channel_webhook_events ADD CONSTRAINT channel_webhook_events_channel_account_id_external_event_id_key UNIQUE (channel_account_id, external_event_id);

ALTER TABLE ONLY public.channel_webhook_events ADD CONSTRAINT channel_webhook_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.crm_leads ADD CONSTRAINT crm_leads_contact_id_key UNIQUE (contact_id);

ALTER TABLE ONLY public.crm_leads ADD CONSTRAINT crm_leads_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.customer_portal_access ADD CONSTRAINT customer_portal_access_crm_lead_id_key UNIQUE (crm_lead_id);

ALTER TABLE ONLY public.customer_portal_access ADD CONSTRAINT customer_portal_access_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.customer_portal_access ADD CONSTRAINT customer_portal_access_token_hash_key UNIQUE (token_hash);

ALTER TABLE ONLY public.customer_portal_requests ADD CONSTRAINT customer_portal_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.followup_jobs ADD CONSTRAINT followup_jobs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.instagram_oauth_sessions ADD CONSTRAINT instagram_oauth_sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.instagram_oauth_sessions ADD CONSTRAINT instagram_oauth_sessions_state_hash_key UNIQUE (state_hash);

ALTER TABLE ONLY public.management_channel_accounts ADD CONSTRAINT management_channel_accounts_pkey PRIMARY KEY (platform, external_user_id);

ALTER TABLE ONLY public.management_channel_updates ADD CONSTRAINT management_channel_updates_pkey PRIMARY KEY (platform, update_key);

ALTER TABLE ONLY public.plan_entitlements ADD CONSTRAINT plan_entitlements_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.plan_entitlements ADD CONSTRAINT plan_entitlements_plan_id_entitlement_key_key UNIQUE (plan_id, entitlement_key);

ALTER TABLE ONLY public.plan_prices ADD CONSTRAINT plan_prices_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.plan_profile_eligibility ADD CONSTRAINT plan_profile_eligibility_pkey PRIMARY KEY (plan_id, profile_type);

ALTER TABLE ONLY public.public_storefront_customer_otps ADD CONSTRAINT public_storefront_customer_otps_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.public_storefront_customer_sessions ADD CONSTRAINT public_storefront_customer_sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.public_storefront_customer_sessions ADD CONSTRAINT public_storefront_customer_sessions_token_hash_key UNIQUE (token_hash);

ALTER TABLE ONLY public.public_storefront_customers ADD CONSTRAINT public_storefront_customers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.public_storefront_customers ADD CONSTRAINT public_storefront_customers_workspace_id_phone_key UNIQUE (workspace_id, phone);

ALTER TABLE ONLY public.public_storefront_requests ADD CONSTRAINT public_storefront_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.public_storefront_requests ADD CONSTRAINT public_storefront_requests_request_number_key UNIQUE (request_number);

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_owner_eligibility_hash_key UNIQUE (owner_eligibility_hash);

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.trial_events ADD CONSTRAINT trial_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_addons ADD CONSTRAINT workspace_addons_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_ai_decisions ADD CONSTRAINT workspace_ai_decisions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_ai_settings ADD CONSTRAINT workspace_ai_settings_pkey PRIMARY KEY (workspace_id);

ALTER TABLE ONLY public.workspace_ai_usage_daily ADD CONSTRAINT workspace_ai_usage_daily_pkey PRIMARY KEY (workspace_id, usage_date);

ALTER TABLE ONLY public.workspace_ai_usage_events ADD CONSTRAINT workspace_ai_usage_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_competitor_sources ADD CONSTRAINT workspace_competitor_sources_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_knowledge_documents ADD CONSTRAINT workspace_knowledge_documents_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_members ADD CONSTRAINT workspace_members_pkey PRIMARY KEY (workspace_id, user_id);

ALTER TABLE ONLY public.workspace_subscriptions ADD CONSTRAINT workspace_subscriptions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspace_usage_counters ADD CONSTRAINT workspace_usage_counters_pkey PRIMARY KEY (workspace_id, entitlement_key, period_start);

ALTER TABLE ONLY public.workspaces ADD CONSTRAINT workspaces_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.workspaces ADD CONSTRAINT workspaces_slug_key UNIQUE (slug);

ALTER TABLE ONLY public.addon_prices ADD CONSTRAINT addon_prices_amount_minor_check CHECK ((amount_minor >= 0));

ALTER TABLE ONLY public.addon_prices ADD CONSTRAINT addon_prices_billing_interval_check CHECK ((billing_interval = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'yearly'::text, 'one_time'::text])));

ALTER TABLE ONLY public.addon_prices ADD CONSTRAINT addon_prices_check CHECK (((effective_until IS NULL) OR (effective_until > effective_from)));

ALTER TABLE ONLY public.automation_rules ADD CONSTRAINT automation_rules_name_check CHECK (((length(name) >= 2) AND (length(name) <= 120)));

ALTER TABLE ONLY public.automation_runs ADD CONSTRAINT automation_runs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'succeeded'::text, 'skipped'::text, 'failed'::text])));

ALTER TABLE ONLY public.business_orders ADD CONSTRAINT business_orders_status_check CHECK ((status = ANY (ARRAY['new'::text, 'confirmed'::text, 'processing'::text, 'ready'::text, 'completed'::text, 'cancelled'::text])));

ALTER TABLE ONLY public.business_orders ADD CONSTRAINT business_orders_total_amount_check CHECK ((total_amount >= (0)::numeric));

ALTER TABLE ONLY public.business_profiles ADD CONSTRAINT business_profiles_profile_type_check CHECK ((profile_type = ANY (ARRAY['insurance'::text, 'services'::text, 'products'::text])));

ALTER TABLE ONLY public.business_reservations ADD CONSTRAINT business_reservations_channel_check CHECK ((channel = ANY (ARRAY['telegram'::text, 'instagram'::text, 'bale'::text, 'rubika'::text, 'web'::text])));

ALTER TABLE ONLY public.business_reservations ADD CONSTRAINT business_reservations_check CHECK ((ends_at > starts_at));

ALTER TABLE ONLY public.business_reservations ADD CONSTRAINT business_reservations_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'confirmed'::text, 'cancelled'::text, 'completed'::text])));

ALTER TABLE ONLY public.central_bot_integrations ADD CONSTRAINT central_bot_integrations_platform_check CHECK ((platform = ANY (ARRAY['telegram'::text, 'bale'::text, 'rubika'::text])));

ALTER TABLE ONLY public.central_bot_integrations ADD CONSTRAINT central_bot_integrations_status_check CHECK ((status = ANY (ARRAY['connected'::text, 'webhook_pending'::text, 'active'::text, 'error'::text])));

ALTER TABLE ONLY public.channel_accounts ADD CONSTRAINT channel_accounts_channel_check CHECK ((channel = ANY (ARRAY['telegram'::text, 'instagram'::text, 'bale'::text, 'rubika'::text])));

ALTER TABLE ONLY public.channel_accounts ADD CONSTRAINT channel_accounts_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'paused'::text, 'error'::text])));

ALTER TABLE ONLY public.channel_contacts ADD CONSTRAINT channel_contacts_channel_check CHECK ((channel = ANY (ARRAY['telegram'::text, 'instagram'::text, 'bale'::text, 'rubika'::text])));

ALTER TABLE ONLY public.channel_conversations ADD CONSTRAINT channel_conversations_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text, 'pending'::text])));

ALTER TABLE ONLY public.channel_conversations ADD CONSTRAINT channel_conversations_unread_count_check CHECK ((unread_count >= 0));

ALTER TABLE ONLY public.channel_messages ADD CONSTRAINT channel_messages_delivery_status_check CHECK ((delivery_status = ANY (ARRAY['received'::text, 'queued'::text, 'sent'::text, 'failed'::text])));

ALTER TABLE ONLY public.channel_messages ADD CONSTRAINT channel_messages_direction_check CHECK ((direction = ANY (ARRAY['inbound'::text, 'outbound'::text])));

ALTER TABLE ONLY public.channel_messages ADD CONSTRAINT channel_messages_sender_type_check CHECK ((sender_type = ANY (ARRAY['customer'::text, 'operator'::text, 'system'::text, 'assistant'::text])));

ALTER TABLE ONLY public.crm_leads ADD CONSTRAINT crm_leads_estimated_value_check CHECK (((estimated_value IS NULL) OR (estimated_value >= (0)::numeric)));

ALTER TABLE ONLY public.crm_leads ADD CONSTRAINT crm_leads_source_check CHECK (((contact_id IS NOT NULL) <> (visitor_id IS NOT NULL)));

ALTER TABLE ONLY public.crm_leads ADD CONSTRAINT crm_leads_stage_check CHECK ((stage = ANY (ARRAY['new'::text, 'contacted'::text, 'qualified'::text, 'proposal'::text, 'won'::text, 'lost'::text])));

ALTER TABLE ONLY public.customer_portal_requests ADD CONSTRAINT customer_portal_requests_request_type_check CHECK ((request_type = ANY (ARRAY['cancel_order'::text, 'change_order'::text, 'cancel_reservation'::text, 'change_reservation'::text])));

ALTER TABLE ONLY public.customer_portal_requests ADD CONSTRAINT customer_portal_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));

ALTER TABLE ONLY public.followup_jobs ADD CONSTRAINT followup_jobs_message_check CHECK (((length(message) >= 1) AND (length(message) <= 4000)));

ALTER TABLE ONLY public.followup_jobs ADD CONSTRAINT followup_jobs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'sent'::text, 'cancelled'::text, 'failed'::text])));

ALTER TABLE ONLY public.instagram_oauth_sessions ADD CONSTRAINT instagram_oauth_sessions_status_check CHECK ((status = ANY (ARRAY['started'::text, 'selecting'::text, 'completed'::text, 'failed'::text])));

ALTER TABLE ONLY public.management_channel_accounts ADD CONSTRAINT management_channel_accounts_platform_check CHECK ((platform = ANY (ARRAY['telegram'::text, 'bale'::text, 'rubika'::text])));

ALTER TABLE ONLY public.management_channel_updates ADD CONSTRAINT management_channel_updates_platform_check CHECK ((platform = ANY (ARRAY['telegram'::text, 'bale'::text, 'rubika'::text])));

ALTER TABLE ONLY public.plan_entitlements ADD CONSTRAINT plan_entitlements_entitlement_key_check CHECK (((length(btrim(entitlement_key)) >= 1) AND (length(btrim(entitlement_key)) <= 100)));

ALTER TABLE ONLY public.plan_entitlements ADD CONSTRAINT plan_entitlements_quantity_limit_check CHECK (((quantity_limit IS NULL) OR (quantity_limit >= 0)));

ALTER TABLE ONLY public.plan_prices ADD CONSTRAINT plan_prices_amount_minor_check CHECK ((amount_minor >= 0));

ALTER TABLE ONLY public.plan_prices ADD CONSTRAINT plan_prices_billing_interval_check CHECK ((billing_interval = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'yearly'::text, 'one_time'::text])));

ALTER TABLE ONLY public.plan_prices ADD CONSTRAINT plan_prices_check CHECK (((effective_until IS NULL) OR (effective_until > effective_from)));

ALTER TABLE ONLY public.plan_profile_eligibility ADD CONSTRAINT plan_profile_eligibility_profile_type_check CHECK ((profile_type = ANY (ARRAY['insurance'::text, 'services'::text, 'products'::text])));

ALTER TABLE ONLY public.public_storefront_requests ADD CONSTRAINT public_storefront_requests_request_type_check CHECK ((request_type = ANY (ARRAY['order'::text, 'appointment'::text, 'property_visit'::text, 'inquiry'::text])));

ALTER TABLE ONLY public.public_storefront_requests ADD CONSTRAINT public_storefront_requests_status_check CHECK ((status = ANY (ARRAY['new'::text, 'confirmed'::text, 'cancelled'::text, 'completed'::text])));

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_check CHECK ((ends_at > started_at));

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_check1 CHECK (((exception_granted_by IS NULL) OR (length(btrim(COALESCE(exception_reason, ''::text))) > 0)));

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_owner_eligibility_hash_check CHECK ((owner_eligibility_hash ~ '^[a-f0-9]{64}$'::text));

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_profile_types_check CHECK (((cardinality(profile_types) > 0) AND (profile_types <@ ARRAY['insurance'::text, 'services'::text, 'products'::text])));

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_status_check CHECK ((status = ANY (ARRAY['active'::text, 'completed'::text, 'converted'::text, 'revoked'::text, 'exception_granted'::text])));

ALTER TABLE ONLY public.trial_events ADD CONSTRAINT trial_events_event_type_check CHECK ((event_type = ANY (ARRAY['started'::text, 'completed'::text, 'converted'::text, 'expired'::text, 'revoked'::text, 'exception_granted'::text, 'exception_denied'::text])));

ALTER TABLE ONLY public.workspace_addons ADD CONSTRAINT workspace_addons_billing_interval_check CHECK ((billing_interval = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'yearly'::text, 'one_time'::text])));

ALTER TABLE ONLY public.workspace_addons ADD CONSTRAINT workspace_addons_check CHECK (((ends_at IS NULL) OR (ends_at > starts_at)));

ALTER TABLE ONLY public.workspace_addons ADD CONSTRAINT workspace_addons_quantity_check CHECK ((quantity > 0));

ALTER TABLE ONLY public.workspace_addons ADD CONSTRAINT workspace_addons_status_check CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text, 'cancelled'::text, 'expired'::text])));

ALTER TABLE ONLY public.workspace_addons ADD CONSTRAINT workspace_addons_unit_amount_minor_check CHECK ((unit_amount_minor >= 0));

ALTER TABLE ONLY public.workspace_ai_decisions ADD CONSTRAINT workspace_ai_decisions_decision_check CHECK ((decision = ANY (ARRAY['reply'::text, 'handoff'::text, 'rules_fallback'::text, 'no_reply'::text, 'error'::text])));

ALTER TABLE ONLY public.workspace_ai_settings ADD CONSTRAINT workspace_ai_settings_allowed_profile_types_check CHECK ((allowed_profile_types <@ ARRAY['insurance'::text, 'services'::text, 'products'::text]));

ALTER TABLE ONLY public.workspace_ai_settings ADD CONSTRAINT workspace_ai_settings_confidence_threshold_check CHECK (((confidence_threshold >= (0)::numeric) AND (confidence_threshold <= (1)::numeric)));

ALTER TABLE ONLY public.workspace_ai_settings ADD CONSTRAINT workspace_ai_settings_fallback_behavior_check CHECK ((fallback_behavior = ANY (ARRAY['handoff'::text, 'rules_only'::text, 'no_reply'::text])));

ALTER TABLE ONLY public.workspace_ai_settings ADD CONSTRAINT workspace_ai_settings_out_of_scope_behavior_check CHECK ((out_of_scope_behavior = ANY (ARRAY['handoff'::text, 'no_reply'::text])));

ALTER TABLE ONLY public.workspace_ai_settings ADD CONSTRAINT workspace_ai_settings_provider_check CHECK ((provider = ANY (ARRAY['workers_ai'::text, 'openai_compatible'::text])));

ALTER TABLE ONLY public.workspace_ai_usage_daily ADD CONSTRAINT workspace_ai_usage_daily_inbound_messages_check CHECK ((inbound_messages >= 0));

ALTER TABLE ONLY public.workspace_ai_usage_daily ADD CONSTRAINT workspace_ai_usage_daily_input_characters_check CHECK ((input_characters >= 0));

ALTER TABLE ONLY public.workspace_ai_usage_daily ADD CONSTRAINT workspace_ai_usage_daily_model_requests_check CHECK ((model_requests >= 0));

ALTER TABLE ONLY public.workspace_ai_usage_daily ADD CONSTRAINT workspace_ai_usage_daily_output_characters_check CHECK ((output_characters >= 0));

ALTER TABLE ONLY public.workspace_ai_usage_events ADD CONSTRAINT workspace_ai_usage_events_channel_check CHECK ((channel = ANY (ARRAY['telegram'::text, 'instagram'::text, 'internal_test'::text])));

ALTER TABLE ONLY public.workspace_ai_usage_events ADD CONSTRAINT workspace_ai_usage_events_event_type_check CHECK ((event_type = ANY (ARRAY['message_accepted'::text, 'model_request'::text, 'quota_blocked'::text, 'feature_blocked'::text])));

ALTER TABLE ONLY public.workspace_ai_usage_events ADD CONSTRAINT workspace_ai_usage_events_input_characters_check CHECK ((input_characters >= 0));

ALTER TABLE ONLY public.workspace_ai_usage_events ADD CONSTRAINT workspace_ai_usage_events_output_characters_check CHECK ((output_characters >= 0));

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_availability_status_check CHECK ((availability_status = ANY (ARRAY['available'::text, 'unavailable'::text, 'preorder'::text, 'on_request'::text])));

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_item_type_check CHECK ((item_type = ANY (ARRAY['product'::text, 'service'::text])));

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 180)));

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_price_minor_check CHECK (((price_minor IS NULL) OR (price_minor >= 0)));

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_public_url_check CHECK (((public_url IS NULL) OR (public_url ~ '^https?://'::text)));

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_stock_quantity_check CHECK (((stock_quantity IS NULL) OR (stock_quantity >= 0)));

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observat_external_product_name_check CHECK (((char_length(external_product_name) >= 1) AND (char_length(external_product_name) <= 180)));

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observati_external_product_url_check CHECK ((external_product_url ~ '^https://'::text));

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_check CHECK ((expires_at > observed_at));

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_check1 CHECK ((expires_at <= (observed_at + '30 days'::interval)));

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text));

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_match_confidence_check CHECK (((match_confidence >= (0)::numeric) AND (match_confidence <= (1)::numeric)));

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_price_minor_check CHECK ((price_minor >= 0));

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_status_check CHECK ((status = ANY (ARRAY['active'::text, 'archived'::text])));

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_variant_label_check CHECK ((char_length(variant_label) <= 180));

ALTER TABLE ONLY public.workspace_competitor_sources ADD CONSTRAINT workspace_competitor_sources_access_method_check CHECK ((access_method = ANY (ARRAY['manual'::text, 'approved_feed'::text, 'api'::text])));

ALTER TABLE ONLY public.workspace_competitor_sources ADD CONSTRAINT workspace_competitor_sources_base_url_check CHECK ((base_url ~ '^https://'::text));

ALTER TABLE ONLY public.workspace_competitor_sources ADD CONSTRAINT workspace_competitor_sources_domain_check CHECK (((char_length(domain) >= 1) AND (char_length(domain) <= 253)));

ALTER TABLE ONLY public.workspace_competitor_sources ADD CONSTRAINT workspace_competitor_sources_source_name_check CHECK (((char_length(source_name) >= 1) AND (char_length(source_name) <= 120)));

ALTER TABLE ONLY public.workspace_competitor_sources ADD CONSTRAINT workspace_competitor_sources_status_check CHECK ((status = ANY (ARRAY['active'::text, 'paused'::text])));

ALTER TABLE ONLY public.workspace_knowledge_documents ADD CONSTRAINT workspace_knowledge_documents_content_check CHECK (((length(content) >= 1) AND (length(content) <= 30000)));

ALTER TABLE ONLY public.workspace_knowledge_documents ADD CONSTRAINT workspace_knowledge_documents_document_type_check CHECK ((document_type = ANY (ARRAY['general'::text, 'insurance_product'::text, 'service'::text, 'faq'::text, 'policy'::text])));

ALTER TABLE ONLY public.workspace_knowledge_documents ADD CONSTRAINT workspace_knowledge_documents_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'archived'::text])));

ALTER TABLE ONLY public.workspace_knowledge_documents ADD CONSTRAINT workspace_knowledge_documents_title_check CHECK (((length(title) >= 1) AND (length(title) <= 180)));

ALTER TABLE ONLY public.workspace_members ADD CONSTRAINT workspace_members_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'operator'::text, 'viewer'::text])));

ALTER TABLE ONLY public.workspace_subscriptions ADD CONSTRAINT workspace_subscriptions_amount_minor_check CHECK (((amount_minor IS NULL) OR (amount_minor >= 0)));

ALTER TABLE ONLY public.workspace_subscriptions ADD CONSTRAINT workspace_subscriptions_billing_interval_check CHECK ((billing_interval = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'yearly'::text, 'one_time'::text, 'trial'::text])));

ALTER TABLE ONLY public.workspace_subscriptions ADD CONSTRAINT workspace_subscriptions_check CHECK (((current_period_ends_at IS NULL) OR (current_period_starts_at IS NULL) OR (current_period_ends_at > current_period_starts_at)));

ALTER TABLE ONLY public.workspace_subscriptions ADD CONSTRAINT workspace_subscriptions_status_check CHECK ((status = ANY (ARRAY['trialing'::text, 'pending'::text, 'active'::text, 'past_due'::text, 'suspended'::text, 'cancelled'::text, 'expired'::text])));

ALTER TABLE ONLY public.workspace_usage_counters ADD CONSTRAINT workspace_usage_counters_check CHECK ((period_end > period_start));

ALTER TABLE ONLY public.workspace_usage_counters ADD CONSTRAINT workspace_usage_counters_used_quantity_check CHECK ((used_quantity >= 0));

ALTER TABLE ONLY public.workspaces ADD CONSTRAINT workspaces_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 160)));

ALTER TABLE ONLY public.workspaces ADD CONSTRAINT workspaces_status_check CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text, 'archived'::text])));

ALTER TABLE ONLY public.addon_prices ADD CONSTRAINT addon_prices_addon_id_fkey FOREIGN KEY (addon_id) REFERENCES addons(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.automation_rules ADD CONSTRAINT automation_rules_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.automation_runs ADD CONSTRAINT automation_runs_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES automation_rules(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.automation_runs ADD CONSTRAINT automation_runs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.bots ADD CONSTRAINT bots_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.business_orders ADD CONSTRAINT business_orders_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES channel_conversations(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.business_orders ADD CONSTRAINT business_orders_crm_lead_id_fkey FOREIGN KEY (crm_lead_id) REFERENCES crm_leads(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.business_orders ADD CONSTRAINT business_orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public_storefront_customers(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.business_orders ADD CONSTRAINT business_orders_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.business_profiles ADD CONSTRAINT business_profiles_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.business_reservations ADD CONSTRAINT business_reservations_channel_account_id_fkey FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.business_reservations ADD CONSTRAINT business_reservations_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES channel_conversations(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.business_reservations ADD CONSTRAINT business_reservations_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.channel_accounts ADD CONSTRAINT channel_accounts_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.channel_contacts ADD CONSTRAINT channel_contacts_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.channel_conversations ADD CONSTRAINT channel_conversations_assigned_to_user_id_fkey FOREIGN KEY (assigned_to_user_id) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.channel_conversations ADD CONSTRAINT channel_conversations_channel_account_id_fkey FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.channel_conversations ADD CONSTRAINT channel_conversations_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES channel_contacts(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.channel_conversations ADD CONSTRAINT channel_conversations_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.channel_messages ADD CONSTRAINT channel_messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES channel_conversations(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.channel_webhook_events ADD CONSTRAINT channel_webhook_events_channel_account_id_fkey FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.crm_leads ADD CONSTRAINT crm_leads_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES channel_contacts(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.crm_leads ADD CONSTRAINT crm_leads_visitor_id_fkey FOREIGN KEY (visitor_id) REFERENCES bot_visitors(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.crm_leads ADD CONSTRAINT crm_leads_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_portal_access ADD CONSTRAINT customer_portal_access_crm_lead_id_fkey FOREIGN KEY (crm_lead_id) REFERENCES crm_leads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_portal_access ADD CONSTRAINT customer_portal_access_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_portal_requests ADD CONSTRAINT customer_portal_requests_crm_lead_id_fkey FOREIGN KEY (crm_lead_id) REFERENCES crm_leads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_portal_requests ADD CONSTRAINT customer_portal_requests_target_order_id_fkey FOREIGN KEY (target_order_id) REFERENCES business_orders(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.customer_portal_requests ADD CONSTRAINT customer_portal_requests_target_reservation_id_fkey FOREIGN KEY (target_reservation_id) REFERENCES business_reservations(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.customer_portal_requests ADD CONSTRAINT customer_portal_requests_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.followup_jobs ADD CONSTRAINT followup_jobs_channel_account_id_fkey FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.followup_jobs ADD CONSTRAINT followup_jobs_crm_lead_id_fkey FOREIGN KEY (crm_lead_id) REFERENCES crm_leads(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.followup_jobs ADD CONSTRAINT followup_jobs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.instagram_oauth_sessions ADD CONSTRAINT instagram_oauth_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.instagram_oauth_sessions ADD CONSTRAINT instagram_oauth_sessions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.licenses ADD CONSTRAINT licenses_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.management_channel_accounts ADD CONSTRAINT management_channel_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.plan_entitlements ADD CONSTRAINT plan_entitlements_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES license_plans(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.plan_prices ADD CONSTRAINT plan_prices_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES license_plans(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.plan_profile_eligibility ADD CONSTRAINT plan_profile_eligibility_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES license_plans(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.public_storefront_customer_otps ADD CONSTRAINT public_storefront_customer_otps_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.public_storefront_customer_sessions ADD CONSTRAINT public_storefront_customer_sessions_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public_storefront_customers(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.public_storefront_customers ADD CONSTRAINT public_storefront_customers_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.public_storefront_requests ADD CONSTRAINT public_storefront_requests_channel_account_id_fkey FOREIGN KEY (channel_account_id) REFERENCES channel_accounts(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.public_storefront_requests ADD CONSTRAINT public_storefront_requests_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES channel_conversations(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.public_storefront_requests ADD CONSTRAINT public_storefront_requests_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public_storefront_customers(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.public_storefront_requests ADD CONSTRAINT public_storefront_requests_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.subscriptions ADD CONSTRAINT subscriptions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_exception_granted_by_fkey FOREIGN KEY (exception_granted_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.trial_claims ADD CONSTRAINT trial_claims_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.trial_events ADD CONSTRAINT trial_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.trial_events ADD CONSTRAINT trial_events_trial_claim_id_fkey FOREIGN KEY (trial_claim_id) REFERENCES trial_claims(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.workspace_addons ADD CONSTRAINT workspace_addons_addon_id_fkey FOREIGN KEY (addon_id) REFERENCES addons(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.workspace_addons ADD CONSTRAINT workspace_addons_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.workspace_ai_decisions ADD CONSTRAINT workspace_ai_decisions_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES channel_conversations(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_ai_decisions ADD CONSTRAINT workspace_ai_decisions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_ai_settings ADD CONSTRAINT workspace_ai_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_ai_settings ADD CONSTRAINT workspace_ai_settings_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_ai_usage_daily ADD CONSTRAINT workspace_ai_usage_daily_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_ai_usage_events ADD CONSTRAINT workspace_ai_usage_events_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES channel_conversations(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_ai_usage_events ADD CONSTRAINT workspace_ai_usage_events_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_created_by_fkey FOREIGN KEY (created_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_catalog_items ADD CONSTRAINT workspace_catalog_items_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_catalog_item_id_fkey FOREIGN KEY (catalog_item_id) REFERENCES workspace_catalog_items(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_created_by_fkey FOREIGN KEY (created_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_source_id_fkey FOREIGN KEY (source_id) REFERENCES workspace_competitor_sources(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.workspace_competitor_price_observations ADD CONSTRAINT workspace_competitor_price_observations_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_competitor_sources ADD CONSTRAINT workspace_competitor_sources_created_by_fkey FOREIGN KEY (created_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_competitor_sources ADD CONSTRAINT workspace_competitor_sources_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_knowledge_documents ADD CONSTRAINT workspace_knowledge_documents_created_by_fkey FOREIGN KEY (created_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_knowledge_documents ADD CONSTRAINT workspace_knowledge_documents_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_knowledge_documents ADD CONSTRAINT workspace_knowledge_documents_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_members ADD CONSTRAINT workspace_members_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_members ADD CONSTRAINT workspace_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_members ADD CONSTRAINT workspace_members_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspace_subscriptions ADD CONSTRAINT workspace_subscriptions_created_by_fkey FOREIGN KEY (created_by) REFERENCES "user"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_subscriptions ADD CONSTRAINT workspace_subscriptions_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES license_plans(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.workspace_subscriptions ADD CONSTRAINT workspace_subscriptions_trial_claim_fk FOREIGN KEY (trial_claim_id) REFERENCES trial_claims(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.workspace_subscriptions ADD CONSTRAINT workspace_subscriptions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.workspace_usage_counters ADD CONSTRAINT workspace_usage_counters_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.workspaces ADD CONSTRAINT workspaces_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES "user"(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS crm_leads_visitor_id_uidx ON public.crm_leads USING btree (visitor_id) WHERE (visitor_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bots_one_unassigned_per_owner ON public.bots USING btree (owner_id) WHERE (workspace_id IS NULL);

CREATE UNIQUE INDEX IF NOT EXISTS idx_competitor_sources_workspace_domain_unique ON public.workspace_competitor_sources USING btree (workspace_id, lower(domain));

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_workspace_unique ON public.subscriptions USING btree (workspace_id) WHERE (workspace_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_catalog_sku_unique ON public.workspace_catalog_items USING btree (workspace_id, lower(sku)) WHERE ((sku IS NOT NULL) AND (btrim(sku) <> ''::text));

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_subscriptions_one_current ON public.workspace_subscriptions USING btree (workspace_id) WHERE (status = ANY (ARRAY['trialing'::text, 'pending'::text, 'active'::text, 'past_due'::text, 'suspended'::text]));

CREATE INDEX IF NOT EXISTS automation_rules_workspace_idx ON public.automation_rules USING btree (workspace_id, enabled, updated_at DESC);

CREATE INDEX IF NOT EXISTS automation_runs_workspace_idx ON public.automation_runs USING btree (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS business_orders_conversation_idx ON public.business_orders USING btree (conversation_id, created_at DESC) WHERE (conversation_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS business_orders_lead_idx ON public.business_orders USING btree (crm_lead_id) WHERE (crm_lead_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS business_orders_workspace_status_idx ON public.business_orders USING btree (workspace_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS business_reservations_conversation_idx ON public.business_reservations USING btree (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS business_reservations_workspace_date_idx ON public.business_reservations USING btree (workspace_id, starts_at DESC);

CREATE INDEX IF NOT EXISTS business_reservations_workspace_time_idx ON public.business_reservations USING btree (workspace_id, starts_at, ends_at) WHERE (status = ANY (ARRAY['requested'::text, 'confirmed'::text]));

CREATE INDEX IF NOT EXISTS channel_conversations_assignee_idx ON public.channel_conversations USING btree (workspace_id, assigned_operator_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS crm_leads_followup_idx ON public.crm_leads USING btree (workspace_id, next_followup_at) WHERE (next_followup_at IS NOT NULL);

CREATE INDEX IF NOT EXISTS crm_leads_workspace_stage_idx ON public.crm_leads USING btree (workspace_id, stage, updated_at DESC);

CREATE INDEX IF NOT EXISTS customer_portal_access_workspace_idx ON public.customer_portal_access USING btree (workspace_id, expires_at) WHERE (revoked_at IS NULL);

CREATE INDEX IF NOT EXISTS customer_portal_requests_workspace_idx ON public.customer_portal_requests USING btree (workspace_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS followup_jobs_due_idx ON public.followup_jobs USING btree (scheduled_at) WHERE (status = 'pending'::text);

CREATE INDEX IF NOT EXISTS idx_addon_prices_lookup ON public.addon_prices USING btree (addon_id, billing_interval, currency_code, is_active);

CREATE INDEX IF NOT EXISTS idx_bots_owner_workspace ON public.bots USING btree (owner_id, workspace_id) WHERE (workspace_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_bots_workspace_created ON public.bots USING btree (workspace_id, created_at DESC) WHERE (workspace_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_bots_workspace_owner_created ON public.bots USING btree (workspace_id, owner_id, created_at DESC) WHERE (workspace_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_business_profiles_workspace_active ON public.business_profiles USING btree (workspace_id, is_active);

CREATE INDEX IF NOT EXISTS idx_channel_accounts_workspace_status ON public.channel_accounts USING btree (workspace_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_contacts_identity ON public.channel_contacts USING btree (workspace_id, identity_key) WHERE (identity_key IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_channel_contacts_workspace_seen ON public.channel_contacts USING btree (workspace_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_conversations_assignee ON public.channel_conversations USING btree (workspace_id, assigned_to_user_id, status, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_conversations_handoff_queue ON public.channel_conversations USING btree (workspace_id, status, handoff_requested_at DESC) WHERE (status = 'pending'::text);

CREATE INDEX IF NOT EXISTS idx_channel_conversations_workspace_last_message ON public.channel_conversations USING btree (workspace_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_messages_conversation_created ON public.channel_messages USING btree (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_channel_webhook_events_pending ON public.channel_webhook_events USING btree (received_at) WHERE (processed_at IS NULL);

CREATE INDEX IF NOT EXISTS idx_competitor_observations_source ON public.workspace_competitor_price_observations USING btree (source_id, observed_at DESC);

CREATE INDEX IF NOT EXISTS idx_competitor_observations_workspace_item_fresh ON public.workspace_competitor_price_observations USING btree (workspace_id, catalog_item_id, expires_at DESC) WHERE (status = 'active'::text);

CREATE INDEX IF NOT EXISTS idx_competitor_sources_workspace_status ON public.workspace_competitor_sources USING btree (workspace_id, status);

CREATE INDEX IF NOT EXISTS idx_licenses_workspace_status ON public.licenses USING btree (workspace_id, status, expires_at DESC) WHERE (workspace_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_plan_prices_lookup ON public.plan_prices USING btree (plan_id, billing_interval, currency_code, is_active);

CREATE INDEX IF NOT EXISTS idx_trial_claims_owner_user ON public.trial_claims USING btree (owner_user_id, created_at DESC) WHERE (owner_user_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_trial_claims_workspace_status ON public.trial_claims USING btree (workspace_id, status, ends_at DESC);

CREATE INDEX IF NOT EXISTS idx_trial_events_claim_time ON public.trial_events USING btree (trial_claim_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_addons_active ON public.workspace_addons USING btree (workspace_id, status, ends_at);

CREATE INDEX IF NOT EXISTS idx_workspace_ai_decisions_recent ON public.workspace_ai_decisions USING btree (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_ai_usage_daily_date ON public.workspace_ai_usage_daily USING btree (usage_date DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_ai_usage_events_workspace_recent ON public.workspace_ai_usage_events USING btree (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_catalog_active_type ON public.workspace_catalog_items USING btree (workspace_id, item_type, is_active, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_catalog_name_search ON public.workspace_catalog_items USING gin (to_tsvector('simple'::regconfig, ((name || ' '::text) || COALESCE(sku, ''::text))));

CREATE INDEX IF NOT EXISTS idx_workspace_knowledge_active ON public.workspace_knowledge_documents USING btree (workspace_id, status, document_type, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON public.workspace_members USING btree (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_created ON public.workspace_subscriptions USING btree (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_status_period ON public.workspace_subscriptions USING btree (status, current_period_ends_at);

CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_workspace_created ON public.workspace_subscriptions USING btree (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_usage_period ON public.workspace_usage_counters USING btree (workspace_id, period_end);

CREATE INDEX IF NOT EXISTS idx_workspaces_owner_created ON public.workspaces USING btree (owner_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS instagram_oauth_sessions_expiry_idx ON public.instagram_oauth_sessions USING btree (expires_at);

CREATE INDEX IF NOT EXISTS instagram_oauth_sessions_user_idx ON public.instagram_oauth_sessions USING btree (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS management_channel_accounts_user_idx ON public.management_channel_accounts USING btree (user_id, platform);

CREATE INDEX IF NOT EXISTS management_channel_updates_received_idx ON public.management_channel_updates USING btree (received_at);

CREATE INDEX IF NOT EXISTS public_storefront_customer_otps_lookup_idx ON public.public_storefront_customer_otps USING btree (workspace_id, phone, created_at DESC);

CREATE INDEX IF NOT EXISTS public_storefront_customer_sessions_customer_idx ON public.public_storefront_customer_sessions USING btree (customer_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS public_storefront_customers_workspace_idx ON public.public_storefront_customers USING btree (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS public_storefront_requests_conversation_idx ON public.public_storefront_requests USING btree (conversation_id) WHERE (conversation_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS public_storefront_requests_workspace_created_idx ON public.public_storefront_requests USING btree (workspace_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.app_public_management_bot_info(target_platform text)
 RETURNS TABLE(platform text, bot_username text, status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT c.platform,c.bot_username,c.status FROM public.central_bot_integrations c
 WHERE c.platform=target_platform AND c.status='active' LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION public.prevent_trial_event_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.actor_user_id IS NOT NULL
     AND NEW.actor_user_id IS NULL
     AND (to_jsonb(NEW) - 'actor_user_id') = (to_jsonb(OLD) - 'actor_user_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'trial_events is append-only; insert a corrective event instead';
END;
$function$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='trial_events_no_update' AND tgrelid='public.trial_events'::regclass AND NOT tgisinternal) THEN CREATE TRIGGER trial_events_no_update BEFORE DELETE OR UPDATE ON public.trial_events FOR EACH ROW EXECUTE FUNCTION prevent_trial_event_mutation(); END IF; END $$;

CREATE TABLE IF NOT EXISTS public.schema_migrations (version text PRIMARY KEY, name text NOT NULL, checksum char(64) NOT NULL, applied_at timestamptz NOT NULL DEFAULT now(), applied_by text NOT NULL DEFAULT current_user);

GRANT USAGE ON SCHEMA public TO app_preview_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_preview_runtime;

GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO app_preview_runtime;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO app_preview_runtime;

REVOKE ALL ON FUNCTION public.app_public_management_bot_info(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.app_public_management_bot_info(text) TO app_preview_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE telegram_saas_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_preview_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE telegram_saas_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_preview_runtime;

GRANT app_preview_runtime TO telegram_saas_owner WITH SET TRUE;

GRANT USAGE ON TYPE public.bot_status, public.conversation_status TO app_preview_runtime;

ALTER DEFAULT PRIVILEGES FOR ROLE telegram_saas_owner IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO app_preview_runtime;

GRANT app_preview_runtime TO telegram_saas_owner WITH SET TRUE;

COMMIT;