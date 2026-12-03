-- 0025: add explicit AI burst, daily, and payload limits to the trial plan.
-- Existing plan configuration and active subscription snapshots are not overwritten.
INSERT INTO plan_entitlements(plan_id,entitlement_key,quantity_limit,enabled,configuration)
SELECT p.id,v.entitlement_key,v.quantity_limit,true,'{}'::jsonb
FROM license_plans p
CROSS JOIN (VALUES
  ('ai_replies_daily',10::bigint),
  ('ai_requests_per_minute',3::bigint),
  ('ai_input_characters_max',2000::bigint),
  ('ai_output_characters_max',1200::bigint)
) AS v(entitlement_key,quantity_limit)
WHERE p.code='trial-3d'
ON CONFLICT(plan_id,entitlement_key) DO NOTHING;
