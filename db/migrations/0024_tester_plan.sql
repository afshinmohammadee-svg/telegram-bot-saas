-- Internal tester plan: private to Super Admin assignment, unlimited product entitlements, no expiry.
-- This migration is applied only by the Preview migration runner.

WITH tester_plan AS (
  INSERT INTO public.license_plans (
    code,name,description,duration_days,max_bots,max_menus,max_visitors,features,is_active
  )
  VALUES (
    'tester',
    'تستر نامحدود',
    'پلن داخلی برای تست‌کنندگان منتخب؛ بدون انقضا و بدون سقف امکانات محصولی.',
    3650,
    2147483647,
    2147483647,
    NULL,
    '{
      "trial": false,
      "isTester": true,
      "aiReplies": true,
      "autoReplies": true,
      "menuBuilder": true,
      "conversations": true,
      "orders": true,
      "humanHandoff": true,
      "analytics": true,
      "customBranding": true,
      "exportData": true,
      "channels": {
        "telegram": true,
        "instagram": true,
        "bale": true,
        "rubika": true
      }
    }'::jsonb,
    true
  )
  ON CONFLICT (code) DO UPDATE SET
    name=EXCLUDED.name,
    description=EXCLUDED.description,
    duration_days=EXCLUDED.duration_days,
    max_bots=EXCLUDED.max_bots,
    max_menus=EXCLUDED.max_menus,
    max_visitors=NULL,
    features=EXCLUDED.features,
    is_active=true,
    updated_at=now()
  RETURNING id
)
INSERT INTO public.plan_entitlements(plan_id,entitlement_key,quantity_limit,enabled,configuration)
SELECT tester_plan.id, entitlement_key, NULL, true, '{}'::jsonb
FROM tester_plan
CROSS JOIN unnest(ARRAY[
  'ai_input_characters_max',
  'ai_output_characters_max',
  'ai_replies_daily',
  'ai_replies_monthly',
  'ai_requests_per_minute',
  'channels.instagram',
  'channels.telegram',
  'max_bots',
  'max_menus',
  'max_visitors',
  'operator_seats',
  'orders_monthly'
]::text[]) AS entitlement_key
ON CONFLICT(plan_id,entitlement_key) DO UPDATE SET
  quantity_limit=NULL,
  enabled=true,
  configuration='{}'::jsonb,
  updated_at=now();
