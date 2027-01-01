CREATE TABLE IF NOT EXISTS public.business_reservation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL REFERENCES public.business_reservations(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0 AND position < 10),
  service_id text NOT NULL,
  service_name text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  price_minor bigint CHECK (price_minor IS NULL OR price_minor >= 0),
  price_from boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  UNIQUE (reservation_id, position)
);
CREATE INDEX IF NOT EXISTS business_reservation_items_workspace_idx
  ON public.business_reservation_items(workspace_id, reservation_id, position);
INSERT INTO public.business_reservation_items (
  workspace_id, reservation_id, position, service_id, service_name,
  starts_at, ends_at, duration_minutes, price_minor, price_from
)
SELECT r.workspace_id, r.id, 0, r.service_id, r.service_name,
  r.starts_at, r.ends_at,
  GREATEST(5, LEAST(480, CEIL(EXTRACT(EPOCH FROM (r.ends_at-r.starts_at))/60)::integer)),
  NULL, false
FROM public.business_reservations r
WHERE NOT EXISTS (
  SELECT 1 FROM public.business_reservation_items i WHERE i.reservation_id=r.id
);
