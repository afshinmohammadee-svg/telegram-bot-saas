-- Preserve legacy Telegram visitors as workspace-scoped CRM profiles.
-- Only exact Telegram visitor IDs are carried over; no cross-channel identity is inferred.
BEGIN;
DO $$ BEGIN
  IF current_setting('telegramyar.allow_main_reconciliation', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Set telegramyar.allow_main_reconciliation=true only on an isolated rehearsal branch';
  END IF;
END $$;

WITH inserted_leads AS (
  INSERT INTO public.crm_leads (
    workspace_id,visitor_id,stage,notes,source_channel,source_label,
    source_display_name,source_username,source_last_seen_at
  )
  SELECT b.workspace_id,v.id,'new','',
    'telegram','Telegram',
    coalesce(nullif(trim(concat_ws(' ',v.first_name,v.last_name)),''),nullif(v.username,''),'مشتری'),
    coalesce(v.username,''),
    v.last_seen_at
  FROM public.bot_visitors v
  JOIN public.bots b ON b.id=v.bot_id
  WHERE b.workspace_id IS NOT NULL AND v.is_bot=false
  ON CONFLICT (visitor_id) WHERE visitor_id IS NOT NULL DO NOTHING
  RETURNING id,workspace_id,visitor_id
), all_legacy_leads AS (
  SELECT id,workspace_id,visitor_id FROM inserted_leads
  UNION ALL
  SELECT l.id,l.workspace_id,l.visitor_id
  FROM public.crm_leads l
  JOIN public.bot_visitors v ON v.id=l.visitor_id
  WHERE l.visitor_id IS NOT NULL AND l.merged_into_lead_id IS NULL
)
INSERT INTO public.crm_customer_identities (
  workspace_id,crm_lead_id,visitor_id,channel,external_customer_id,
  verification_method,verification_evidence
)
SELECT l.workspace_id,l.id,v.id,'telegram',v.telegram_user_id::text,
       'primary','شناسه اصلی بازدیدکننده تلگرام'
FROM all_legacy_leads l
JOIN public.bot_visitors v ON v.id=l.visitor_id
ON CONFLICT DO NOTHING;

UPDATE public.management_channel_accounts m
SET active_workspace_id=w.id
FROM public.workspaces w
WHERE m.user_id=w.owner_user_id
  AND w.slug LIKE 'legacy-%'
  AND m.active_workspace_id IS NULL;

COMMIT;
