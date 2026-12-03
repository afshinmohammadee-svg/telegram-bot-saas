-- 0014: seed the limited three-day trial catalog entry.
-- Existing plan configuration is never overwritten by this seed.

INSERT INTO license_plans (
  code, name, description, duration_days, max_bots, max_menus, max_visitors,
  features, is_active
)
VALUES (
  'trial-3d',
  'آزمایشی سه‌روزه',
  'پلن آزمایشی محدود برای ارزیابی امکانات پایه',
  3,
  1,
  3,
  100,
  '{"channels":{"telegram":true,"instagram":false},"aiReplies":true,"humanHandoff":true,"orders":true,"trial":true}'::jsonb,
  true
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO plan_profile_eligibility (plan_id, profile_type)
SELECT p.id, profile.profile_type
FROM license_plans p
CROSS JOIN (VALUES ('insurance'), ('services'), ('products')) AS profile(profile_type)
WHERE p.code = 'trial-3d'
ON CONFLICT (plan_id, profile_type) DO NOTHING;

INSERT INTO plan_entitlements (plan_id, entitlement_key, quantity_limit, enabled, configuration)
SELECT p.id, item.entitlement_key, item.quantity_limit, item.enabled, item.configuration::jsonb
FROM license_plans p
CROSS JOIN (VALUES
  ('max_bots', 1::bigint, true, '{}'::text),
  ('max_menus', 3::bigint, true, '{}'::text),
  ('max_visitors', 100::bigint, true, '{}'::text),
  ('ai_replies_monthly', 100::bigint, true, '{}'::text),
  ('operator_seats', 1::bigint, true, '{}'::text),
  ('orders_monthly', 50::bigint, true, '{}'::text),
  ('channels.telegram', NULL::bigint, true, '{}'::text),
  ('channels.instagram', NULL::bigint, false, '{}'::text)
) AS item(entitlement_key, quantity_limit, enabled, configuration)
WHERE p.code = 'trial-3d'
ON CONFLICT (plan_id, entitlement_key) DO NOTHING;
