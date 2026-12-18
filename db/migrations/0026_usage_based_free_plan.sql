BEGIN;

-- Convert the existing three-day trial into a non-expiring, usage-limited free plan.
-- The internal plan code stays stable so existing workspaces and signup flows remain compatible.
UPDATE public.license_plans
SET name='رایگان ماهانه',
    description='رایگان و بدون تاریخ انقضا؛ تا ۱۵ رزرو یا ۱۵ فروش در هر ماه. سهمیه‌ها از پنل سوپر ادمین قابل تغییر هستند.',
    duration_days=3650,
    features=jsonb_set(COALESCE(features,'{}'::jsonb),'{trial}','false'::jsonb,true),
    updated_at=now()
WHERE code='trial-3d';

INSERT INTO public.plan_entitlements(plan_id,entitlement_key,quantity_limit,enabled,configuration)
SELECT p.id,quota.entitlement_key,15,true,'{}'::jsonb
FROM public.license_plans p
CROSS JOIN (VALUES ('reservations_monthly'),('orders_monthly')) AS quota(entitlement_key)
WHERE p.code='trial-3d'
ON CONFLICT(plan_id,entitlement_key) DO UPDATE
SET quantity_limit=15,enabled=true,configuration='{}'::jsonb,updated_at=now();

-- Active free subscriptions do not expire by date; monthly usage is enforced separately.
UPDATE public.workspace_subscriptions s
SET status='active',
    current_period_ends_at=NULL,
    entitlement_snapshot=jsonb_set(
      jsonb_set(COALESCE(s.entitlement_snapshot,'{}'::jsonb),'{planName}','"رایگان ماهانه"'::jsonb,true),
      '{trial}','false'::jsonb,true
    ),
    updated_at=now()
FROM public.license_plans p
WHERE s.plan_id=p.id AND p.code='trial-3d' AND s.status IN ('trialing','active');

UPDATE public.trial_claims tc
SET status='active',
    ends_at='9999-12-31 23:59:59.999+00'::timestamptz,
    updated_at=now()
WHERE tc.workspace_id IN (
  SELECT s.workspace_id
  FROM public.workspace_subscriptions s
  JOIN public.license_plans p ON p.id=s.plan_id
  WHERE p.code='trial-3d' AND s.status='active'
);

UPDATE public.subscriptions legacy
SET expires_at='9999-12-31 23:59:59.999+00'::timestamptz,
    updated_at=now()
WHERE legacy.workspace_id IN (
  SELECT s.workspace_id
  FROM public.workspace_subscriptions s
  JOIN public.license_plans p ON p.id=s.plan_id
  WHERE p.code='trial-3d' AND s.status='active'
);

CREATE INDEX IF NOT EXISTS idx_business_reservations_workspace_created_status
  ON public.business_reservations(workspace_id,created_at,status);
CREATE INDEX IF NOT EXISTS idx_business_orders_workspace_created_status
  ON public.business_orders(workspace_id,created_at,status);

COMMIT;
