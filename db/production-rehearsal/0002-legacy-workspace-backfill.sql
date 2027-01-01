-- Legacy Production data backfill rehearsal. Run only after 0001 schema reconciliation.
-- This is isolated from the Preview runner and must never be applied to Main directly.
BEGIN;
DO $$ BEGIN
  IF current_setting('telegramyar.allow_main_reconciliation', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Set telegramyar.allow_main_reconciliation=true only on an isolated rehearsal branch';
  END IF;
END $$;

-- One workspace per legacy business owner; customer-only accounts are not promoted to workspaces.
INSERT INTO public.workspaces (owner_user_id, name, slug, status, locale, timezone)
SELECT u.id,
       left(coalesce(nullif(btrim(b.business_name),''), nullif(btrim(b.display_name),''), nullif(btrim(u.name),''), 'فضای کاری'),160),
       'legacy-' || substr(md5(u.id),1,24),
       'active','fa-IR','Asia/Tehran'
FROM (
  SELECT owner_id AS user_id FROM public.bots
  UNION
  SELECT user_id FROM public.licenses WHERE user_id IS NOT NULL
  UNION
  SELECT user_id FROM public.subscriptions WHERE user_id IS NOT NULL
) legacy_owners
JOIN public."user" u ON u.id=legacy_owners.user_id
LEFT JOIN LATERAL (
  SELECT business_name,display_name
  FROM public.bots b0
  WHERE b0.owner_id=u.id
  ORDER BY b0.created_at,b0.id
  LIMIT 1
) b ON true
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.workspace_members (workspace_id,user_id,role,permissions,joined_at,created_at)
SELECT w.id,w.owner_user_id,'owner','{}'::jsonb,now(),now()
FROM public.workspaces w
WHERE w.slug LIKE 'legacy-%' AND w.owner_user_id IS NOT NULL
ON CONFLICT (workspace_id,user_id) DO NOTHING;

UPDATE public.bots b
SET workspace_id=w.id,updated_at=now()
FROM public.workspaces w
WHERE b.owner_id=w.owner_user_id AND b.workspace_id IS NULL AND w.slug LIKE 'legacy-%';

UPDATE public.licenses l
SET workspace_id=w.id,updated_at=now()
FROM public.workspaces w
WHERE l.user_id=w.owner_user_id AND l.workspace_id IS NULL AND w.slug LIKE 'legacy-%';

UPDATE public.subscriptions s
SET workspace_id=w.id,updated_at=now()
FROM public.workspaces w
WHERE s.user_id=w.owner_user_id AND s.workspace_id IS NULL AND w.slug LIKE 'legacy-%';

-- Preserve every legacy license as a workspace subscription while retaining the legacy
-- licenses/subscriptions rows for backward compatibility and audit.
INSERT INTO public.workspace_subscriptions (
  workspace_id,plan_id,status,billing_interval,currency_code,amount_minor,
  price_snapshot,entitlement_snapshot,starts_at,current_period_starts_at,
  current_period_ends_at,created_by,created_at,updated_at
)
SELECT w.id,l.plan_id,
  CASE
    WHEN l.status='active' AND (l.expires_at IS NULL OR l.expires_at>now()) THEN 'active'
    WHEN l.status='active' THEN 'expired'
    WHEN l.status='suspended' THEN 'suspended'
    WHEN l.status='revoked' THEN 'cancelled'
    WHEN l.status='expired' THEN 'expired'
    ELSE 'pending'
  END,
  'one_time','IRR',NULL,
  jsonb_build_object('legacy',true,'legacyLicenseId',l.id,'legacySubscriptionId',s.id,'legacyPlanId',l.plan_id),
  jsonb_build_object('legacy',true,'limits',coalesce(l.limits_snapshot,'{}'::jsonb),'features',coalesce(l.features_snapshot,'{}'::jsonb)),
  coalesce(s.starts_at,l.starts_at,l.created_at,now()),
  coalesce(s.starts_at,l.starts_at,l.created_at,now()),
  coalesce(s.expires_at,l.expires_at),
  coalesce(l.created_by,s.created_by),
  coalesce(l.created_at,s.created_at,now()),
  now()
FROM public.licenses l
JOIN public.workspaces w ON w.owner_user_id=l.user_id AND w.slug LIKE 'legacy-%'
LEFT JOIN public.subscriptions s ON s.license_id=l.id
WHERE NOT EXISTS (
  SELECT 1 FROM public.workspace_subscriptions ws
  WHERE ws.entitlement_snapshot->>'legacyLicenseId'=l.id::text
);

-- Preserve the legacy bot's business template/name in the workspace profile.
INSERT INTO public.business_profiles (workspace_id,profile_type,display_name,configuration,is_active)
SELECT w.id,
  CASE WHEN b.template_key IN ('insurance','realestate','beauty','shop','clinic','education','restaurant','general','services','products')
       THEN b.template_key ELSE 'general' END,
  coalesce(nullif(btrim(b.business_name),''),nullif(btrim(b.display_name),''),w.name),
  jsonb_build_object('legacyImport',true,'legacyBotId',b.id,'legacyTemplateKey',b.template_key),
  true
FROM public.workspaces w
JOIN LATERAL (
  SELECT id,template_key,business_name,display_name
  FROM public.bots b0
  WHERE b0.workspace_id=w.id
  ORDER BY b0.created_at,b0.id
  LIMIT 1
) b ON true
WHERE w.slug LIKE 'legacy-%'
ON CONFLICT (workspace_id,profile_type) DO NOTHING;

-- Carry existing linked Telegram management identities into the central management table.
INSERT INTO public.management_channel_accounts
  (platform,external_user_id,external_chat_id,user_id,username,display_name,linked_at,last_seen_at)
SELECT 'telegram',telegram_user_id::text,telegram_user_id::text,user_id,telegram_username,NULL,
       coalesce(linked_at,now()),coalesce(last_seen_at,now())
FROM public.customer_telegram_accounts
ON CONFLICT (platform,external_user_id) DO NOTHING;

COMMIT;
