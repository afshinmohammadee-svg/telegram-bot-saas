-- Align business profile type values with the supported business templates.
-- Existing values are preserved; the expanded check also accepts legacy AI profile keys.
ALTER TABLE public.business_profiles
  DROP CONSTRAINT IF EXISTS business_profiles_profile_type_check;

ALTER TABLE public.business_profiles
  ADD CONSTRAINT business_profiles_profile_type_check
  CHECK (profile_type = ANY (ARRAY[
    'insurance','realestate','beauty','shop','clinic','education','restaurant','general',
    'services','products'
  ]::text[]));
