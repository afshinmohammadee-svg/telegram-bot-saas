-- Support atomic multi-resource bookings (for example one staff member plus one workstation).
ALTER TABLE public.business_reservations
  ADD COLUMN IF NOT EXISTS resource_ids text[] NOT NULL DEFAULT '{}';

UPDATE public.business_reservations
SET resource_ids = ARRAY[resource_id]
WHERE resource_id IS NOT NULL
  AND COALESCE(cardinality(resource_ids), 0) = 0;

CREATE INDEX IF NOT EXISTS business_reservations_resource_ids_gin_idx
  ON public.business_reservations USING gin (resource_ids)
  WHERE status IN ('requested', 'confirmed');

DROP FUNCTION IF EXISTS public.app_get_booking_resource_conflicts(uuid, text[], timestamptz, timestamptz);

CREATE FUNCTION public.app_get_booking_resource_conflicts(
  target_workspace_id uuid,
  target_resource_ids text[],
  range_start timestamptz,
  range_end timestamptz
)
RETURNS TABLE(
  resource_id text,
  starts_at timestamptz,
  ends_at timestamptz,
  buffer_before_minutes integer,
  buffer_after_minutes integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT assigned.resource_id, r.starts_at, r.ends_at,
         r.buffer_before_minutes, r.buffer_after_minutes
  FROM public.business_reservations r
  CROSS JOIN LATERAL unnest(
    CASE
      WHEN COALESCE(cardinality(r.resource_ids), 0) > 0 THEN r.resource_ids
      WHEN r.resource_id IS NOT NULL THEN ARRAY[r.resource_id]
      ELSE ARRAY[NULL::text]
    END
  ) AS assigned(resource_id)
  WHERE r.workspace_id = target_workspace_id
    AND (assigned.resource_id = ANY(target_resource_ids) OR r.resource_id IS NULL)
    AND r.status IN ('requested', 'confirmed')
    AND r.starts_at < range_end + interval '4 hours'
    AND r.ends_at > range_start - interval '4 hours'
    AND public.app_can_access_workspace(target_workspace_id)
$$;

REVOKE ALL ON FUNCTION public.app_get_booking_resource_conflicts(uuid, text[], timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_get_booking_resource_conflicts(uuid, text[], timestamptz, timestamptz) TO app_preview_runtime;
