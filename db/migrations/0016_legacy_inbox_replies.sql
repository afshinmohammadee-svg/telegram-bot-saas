-- 0016: allow permission-scoped replies to linked legacy Telegram conversations.
-- Preview only. This does not create or alter any production credentials.

CREATE OR REPLACE FUNCTION public.app_guard_legacy_conversation_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  assignment_changed boolean;
  reply_state_changed boolean;
  other_data_changed boolean;
BEGIN
  assignment_changed :=
       OLD.status IS DISTINCT FROM NEW.status
    OR OLD.assigned_operator_id IS DISTINCT FROM NEW.assigned_operator_id;

  reply_state_changed :=
       OLD.last_message_at IS DISTINCT FROM NEW.last_message_at
    OR OLD.unread_count IS DISTINCT FROM NEW.unread_count;

  other_data_changed :=
    (to_jsonb(OLD) - ARRAY[
      'status', 'assigned_operator_id', 'last_message_at', 'unread_count', 'updated_at'
    ]) IS DISTINCT FROM
    (to_jsonb(NEW) - ARRAY[
      'status', 'assigned_operator_id', 'last_message_at', 'unread_count', 'updated_at'
    ]);

  IF other_data_changed THEN
    RAISE EXCEPTION 'Legacy Inbox history is read-only'
      USING ERRCODE = '42501';
  END IF;

  IF assignment_changed
     AND NOT public.app_has_bot_inbox_permission(OLD.bot_id, 'inbox.assign') THEN
    RAISE EXCEPTION 'Inbox assignment permission required'
      USING ERRCODE = '42501';
  END IF;

  IF reply_state_changed
     AND NOT public.app_has_bot_inbox_permission(OLD.bot_id, 'inbox.reply') THEN
    RAISE EXCEPTION 'Inbox reply permission required'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END
$$;

-- Replies may update delivery/read counters, while assignment/status remains
-- separately protected by the trigger above and the inbox.assign permission.
DROP POLICY IF EXISTS conversations_inbox_update ON public.conversations;
CREATE POLICY conversations_inbox_update
  ON public.conversations
  FOR UPDATE
  USING (
    public.app_has_bot_inbox_permission(bot_id, 'inbox.assign')
    OR public.app_has_bot_inbox_permission(bot_id, 'inbox.reply')
  )
  WITH CHECK (
    public.app_has_bot_inbox_permission(bot_id, 'inbox.assign')
    OR public.app_has_bot_inbox_permission(bot_id, 'inbox.reply')
  );

-- Only operator-originated outbound legacy messages can be inserted.
CREATE POLICY messages_inbox_reply_insert
  ON public.messages
  FOR INSERT
  WITH CHECK (
    direction = 'outbound'
    AND sender_type = 'operator'
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = conversation_id
        AND public.app_has_bot_inbox_permission(c.bot_id, 'inbox.reply')
    )
  );

CREATE POLICY messages_inbox_reply_update
  ON public.messages
  FOR UPDATE
  USING (
    direction = 'outbound'
    AND sender_type = 'operator'
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = conversation_id
        AND public.app_has_bot_inbox_permission(c.bot_id, 'inbox.reply')
    )
  )
  WITH CHECK (
    direction = 'outbound'
    AND sender_type = 'operator'
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = conversation_id
        AND public.app_has_bot_inbox_permission(c.bot_id, 'inbox.reply')
    )
  );

-- Keep legacy outbound delivery updates limited to delivery-related columns.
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
     OR OLD.sender_type <> 'operator'
     OR NEW.direction <> 'outbound'
     OR NEW.sender_type <> 'operator'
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

DROP TRIGGER IF EXISTS messages_inbox_reply_permission_guard ON public.messages;
CREATE TRIGGER messages_inbox_reply_permission_guard
  BEFORE UPDATE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.app_guard_legacy_message_update();

COMMENT ON FUNCTION public.app_guard_legacy_conversation_update()
  IS 'Legacy Inbox permits only assignment/status and permission-scoped reply delivery state changes.';
COMMENT ON FUNCTION public.app_guard_legacy_message_update()
  IS 'Restricts legacy Inbox message updates to permitted outbound delivery fields.';
