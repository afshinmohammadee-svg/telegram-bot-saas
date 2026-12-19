-- Allow a NULL service id to request workspace-wide booking conflicts.
-- This prevents appointments for different salon services from overlapping
-- when the workspace has a single shared booking resource.
CREATE OR REPLACE FUNCTION public.app_get_booking_conflicts(
  target_workspace_id uuid,
  target_service_id text,
  range_start timestamptz,
  range_end timestamptz
)
RETURNS TABLE(service_id text, starts_at timestamptz, ends_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT r.service_id, r.starts_at, r.ends_at
  FROM public.business_reservations r
  WHERE r.workspace_id = target_workspace_id
    AND (target_service_id IS NULL OR r.service_id = target_service_id)
    AND r.status IN ('requested', 'confirmed')
    AND r.starts_at < range_end
    AND r.ends_at > range_start
    AND public.app_can_access_workspace(target_workspace_id)
$$;

REVOKE ALL ON FUNCTION public.app_get_booking_conflicts(uuid, text, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_get_booking_conflicts(uuid, text, timestamptz, timestamptz) TO app_preview_runtime;
