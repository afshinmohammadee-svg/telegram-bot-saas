-- CRM follow-up reminders: in-app only, idempotent, and workspace-scoped.
ALTER TABLE public.crm_activities DROP CONSTRAINT IF EXISTS crm_activities_activity_type_check;
ALTER TABLE public.crm_activities ADD CONSTRAINT crm_activities_activity_type_check
  CHECK (activity_type = ANY (ARRAY[
    'note','stage_changed','assigned','followup_changed','profile_updated',
    'identity_merged','order_created','order_status_changed',
    'reservation_created','reservation_status_changed','followup_reminder_sent'
  ]::text[]));

CREATE UNIQUE INDEX IF NOT EXISTS automation_runs_crm_followup_idempotency_idx
  ON public.automation_runs ((trigger_payload->>'idempotency_key'))
  WHERE trigger_event = 'crm.followup.due';

CREATE INDEX IF NOT EXISTS notifications_crm_followup_user_created_idx
  ON public.notifications (user_id, created_at DESC)
  WHERE kind = 'crm_followup_due';

CREATE OR REPLACE FUNCTION public.app_process_due_crm_followups(p_batch_size integer DEFAULT 50)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  lead_row record;
  run_id uuid;
  notification_id uuid;
  reminder_key text;
  processed integer := 0;
BEGIN
  IF p_batch_size IS NULL OR p_batch_size < 1 OR p_batch_size > 100 THEN
    RAISE EXCEPTION 'p_batch_size must be between 1 and 100';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('telegramyar:crm-followup-reminders', 0));

  FOR lead_row IN
    SELECT l.id AS lead_id, l.workspace_id, l.next_followup_at,
      COALESCE(NULLIF(l.display_name_override, ''), NULLIF(l.source_display_name, ''), 'مشتری') AS customer_name,
      COALESCE(NULLIF(l.next_action, ''), 'پیگیری مشتری') AS next_action,
      COALESCE(assignee.user_id, w.owner_user_id) AS recipient_user_id
    FROM public.crm_leads l
    JOIN public.workspaces w ON w.id = l.workspace_id
    LEFT JOIN LATERAL (
      SELECT m.user_id FROM public.workspace_members m
      WHERE m.workspace_id = l.workspace_id
        AND m.user_id = l.assigned_to_user_id
        AND m.role IN ('owner', 'admin', 'operator')
      LIMIT 1
    ) assignee ON true
    WHERE l.next_followup_at IS NOT NULL
      AND l.next_followup_at <= now()
      AND l.stage NOT IN ('won', 'lost')
      AND l.merged_into_lead_id IS NULL
      AND w.status = 'active'
      AND COALESCE(assignee.user_id, w.owner_user_id) IS NOT NULL
    ORDER BY l.next_followup_at, l.id
    FOR UPDATE OF l SKIP LOCKED
    LIMIT p_batch_size
  LOOP
    reminder_key := 'crm-followup:' || lead_row.lead_id::text || ':' ||
      to_char(lead_row.next_followup_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS.US') || ':' ||
      lead_row.recipient_user_id;
    run_id := NULL;
    notification_id := NULL;

    INSERT INTO public.automation_runs (workspace_id, trigger_event, status, trigger_payload, result, finished_at)
    VALUES (
      lead_row.workspace_id, 'crm.followup.due', 'running',
      jsonb_build_object('lead_id', lead_row.lead_id, 'due_at', lead_row.next_followup_at,
        'recipient_user_id', lead_row.recipient_user_id, 'idempotency_key', reminder_key),
      '{}'::jsonb, NULL
    )
    ON CONFLICT DO NOTHING
    RETURNING id INTO run_id;

    IF run_id IS NULL THEN CONTINUE; END IF;

    INSERT INTO public.notifications (user_id, kind, title, body, scheduled_for, sent_at)
    VALUES (
      lead_row.recipient_user_id, 'crm_followup_due', 'زمان پیگیری مشتری رسیده',
      'مشتری: ' || lead_row.customer_name || E'\n' ||
      'اقدام بعدی: ' || lead_row.next_action || E'\n' ||
      'موعد ثبت‌شده: ' || to_char(lead_row.next_followup_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC',
      lead_row.next_followup_at, now()
    )
    RETURNING id INTO notification_id;

    INSERT INTO public.notification_deliveries (notification_id, channel, delivery_key, status, attempts, sent_at)
    VALUES (notification_id, 'in_app', reminder_key, 'sent', 1, now())
    ON CONFLICT (delivery_key) DO NOTHING;

    INSERT INTO public.crm_activities (workspace_id, crm_lead_id, actor_user_id, activity_type, title, body, metadata)
    VALUES (
      lead_row.workspace_id, lead_row.lead_id, NULL, 'followup_reminder_sent',
      'یادآوری موعد پیگیری',
      'یادآوری داخلی برای ' || lead_row.customer_name || ' در پنل ثبت شد.',
      jsonb_build_object('automation_run_id', run_id, 'notification_id', notification_id,
        'recipient_user_id', lead_row.recipient_user_id, 'due_at', lead_row.next_followup_at,
        'idempotency_key', reminder_key)
    );

    UPDATE public.automation_runs
    SET status = 'succeeded',
      result = jsonb_build_object('notification_id', notification_id, 'channel', 'in_app', 'external_message_sent', false),
      finished_at = now()
    WHERE id = run_id;
    processed := processed + 1;
  END LOOP;
  RETURN processed;
END
$function$;

REVOKE ALL ON FUNCTION public.app_process_due_crm_followups(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_process_due_crm_followups(integer) TO app_preview_runtime;
COMMENT ON FUNCTION public.app_process_due_crm_followups(integer) IS
  'Creates idempotent in-app CRM follow-up reminders for due leads. Never sends external messages.';
