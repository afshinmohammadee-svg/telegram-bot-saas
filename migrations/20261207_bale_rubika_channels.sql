ALTER TABLE public.channel_accounts DROP CONSTRAINT IF EXISTS channel_accounts_channel_check;
ALTER TABLE public.channel_accounts ADD CONSTRAINT channel_accounts_channel_check CHECK (channel = ANY (ARRAY['telegram'::text, 'instagram'::text, 'bale'::text, 'rubika'::text]));

ALTER TABLE public.channel_contacts DROP CONSTRAINT IF EXISTS channel_contacts_channel_check;
ALTER TABLE public.channel_contacts ADD CONSTRAINT channel_contacts_channel_check CHECK (channel = ANY (ARRAY['telegram'::text, 'instagram'::text, 'bale'::text, 'rubika'::text]));

ALTER TABLE public.business_reservations DROP CONSTRAINT IF EXISTS business_reservations_channel_check;
ALTER TABLE public.business_reservations ADD CONSTRAINT business_reservations_channel_check CHECK (channel = ANY (ARRAY['telegram'::text, 'instagram'::text, 'bale'::text, 'rubika'::text, 'web'::text]));

UPDATE public.license_plans
SET features = jsonb_set(
  jsonb_set(COALESCE(features, '{}'::jsonb), '{channels,bale}', 'true'::jsonb, true),
  '{channels,rubika}', 'true'::jsonb, true
), updated_at = now()
WHERE code = 'trial-3d';
UPDATE public.workspace_subscriptions s
SET entitlement_snapshot = COALESCE(s.entitlement_snapshot, '{}'::jsonb) || jsonb_build_object(
  'channels', COALESCE(s.entitlement_snapshot->'channels', '{}'::jsonb) || '{"bale":true,"rubika":true}'::jsonb
), updated_at = now()
FROM public.license_plans p
WHERE s.plan_id = p.id AND p.code = 'trial-3d'
  AND s.status IN ('trialing','active','pending','past_due','suspended');
