-- Resource-aware booking: each reservation may consume one provider, room, table, or other resource.
ALTER TABLE public.business_reservations
  ADD COLUMN IF NOT EXISTS resource_id text,
  ADD COLUMN IF NOT EXISTS resource_name text,
  ADD COLUMN IF NOT EXISTS buffer_before_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS buffer_after_minutes integer NOT NULL DEFAULT 0;

ALTER TABLE public.business_reservations
  ADD CONSTRAINT business_reservations_buffer_before_nonnegative
    CHECK (buffer_before_minutes BETWEEN 0 AND 240) NOT VALID,
  ADD CONSTRAINT business_reservations_buffer_after_nonnegative
    CHECK (buffer_after_minutes BETWEEN 0 AND 240) NOT VALID;

ALTER TABLE public.business_reservations
  VALIDATE CONSTRAINT business_reservations_buffer_before_nonnegative;
ALTER TABLE public.business_reservations
  VALIDATE CONSTRAINT business_reservations_buffer_after_nonnegative;

CREATE INDEX IF NOT EXISTS business_reservations_resource_time_idx
  ON public.business_reservations(workspace_id, resource_id, starts_at, ends_at)
  WHERE status IN ('requested', 'confirmed');

CREATE OR REPLACE FUNCTION public.app_get_booking_resource_conflicts(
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
  SELECT r.resource_id, r.starts_at, r.ends_at,
         r.buffer_before_minutes, r.buffer_after_minutes
  FROM public.business_reservations r
  WHERE r.workspace_id = target_workspace_id
    AND (r.resource_id = ANY(target_resource_ids) OR r.resource_id IS NULL)
    AND r.status IN ('requested', 'confirmed')
    AND r.starts_at < range_end + interval '4 hours'
    AND r.ends_at > range_start - interval '4 hours'
    AND public.app_can_access_workspace(target_workspace_id)
$$;

REVOKE ALL ON FUNCTION public.app_get_booking_resource_conflicts(uuid, text[], timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_get_booking_resource_conflicts(uuid, text[], timestamptz, timestamptz) TO app_preview_runtime;
