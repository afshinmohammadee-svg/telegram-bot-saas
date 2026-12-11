-- 0017: align legacy Inbox reply policies with the legacy messages sender enum.
-- The legacy messages table represents owner/operator replies as sender_type='bot_owner'.

DROP POLICY IF EXISTS messages_inbox_reply_insert ON public.messages;
CREATE POLICY messages_inbox_reply_insert
  ON public.messages
  FOR INSERT
  WITH CHECK (
    direction = 'outbound'
    AND sender_type = 'bot_owner'
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = conversation_id
        AND public.app_has_bot_inbox_permission(c.bot_id, 'inbox.reply')
    )
  );

DROP POLICY IF EXISTS messages_inbox_reply_update ON public.messages;
CREATE POLICY messages_inbox_reply_update
  ON public.messages
  FOR UPDATE
  USING (
    direction = 'outbound'
    AND sender_type = 'bot_owner'
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = conversation_id
        AND public.app_has_bot_inbox_permission(c.bot_id, 'inbox.reply')
    )
  )
  WITH CHECK (
    direction = 'outbound'
    AND sender_type = 'bot_owner'
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = conversation_id
        AND public.app_has_bot_inbox_permission(c.bot_id, 'inbox.reply')
    )
  );

CREATE OR REPLACE FUNCTION public.app_guard_legacy_message_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  can_reply boolean;
BEGIN
  SELECT public.app_has_bot_inbox_permission(c.bot_id, 'inbox.reply')
    INTO can_reply
  FROM public.conversations c
  WHERE c.id = OLD.conversation_id;

  IF NOT COALESCE(can_reply, false)
     OR OLD.direction <> 'outbound'
     OR OLD.sender_type <> 'bot_owner'
     OR NEW.direction <> 'outbound'
     OR NEW.sender_type <> 'bot_owner'
     OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR (to_jsonb(OLD) - ARRAY[
          'text_body', 'delivery_status', 'error_message', 'sent_at',
          'telegram_message_id', 'telegram_payload'
        ]) IS DISTINCT FROM
        (to_jsonb(NEW) - ARRAY[
          'text_body', 'delivery_status', 'error_message', 'sent_at',
          'telegram_message_id', 'telegram_payload'
        ]) THEN
    RAISE EXCEPTION 'Only permitted outbound Inbox message updates are allowed'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END
$$;

COMMENT ON FUNCTION public.app_guard_legacy_message_update()
  IS 'Restricts permitted outbound bot_owner Inbox messages to delivery-related field updates.';
