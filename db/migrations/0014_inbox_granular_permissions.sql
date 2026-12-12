-- 0014: enforce granular Inbox permissions at the database boundary.
-- Requires 0013_workspace_operator_permissions.sql.
-- This migration is intentionally additive and must be applied to Preview only
-- after explicit approval and a reviewed Preview backup/snapshot.

CREATE OR REPLACE FUNCTION public.app_has_inbox_permission(
  target_workspace_id uuid,
  permission_key text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.app_is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.workspaces w
      WHERE w.id = target_workspace_id
        AND w.owner_user_id = public.app_current_context()->>'user_id'
    )
    OR EXISTS (
      SELECT 1
      FROM public.workspace_members m
      WHERE m.workspace_id = target_workspace_id
        AND m.user_id = public.app_current_context()->>'user_id'
        AND (
          m.role IN ('owner', 'admin')
          OR (
            m.role = 'operator'
            AND CASE
              WHEN COALESCE(m.permissions, '{}'::jsonb)->'version' = '1'::jsonb
                THEN COALESCE(m.permissions, '{}'::jsonb)->permission_key = 'true'::jsonb
              ELSE permission_key = 'inbox.read'
            END
          )
        )
    )
$$;

REVOKE ALL ON FUNCTION public.app_has_inbox_permission(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_has_inbox_permission(uuid, text) TO app_preview_runtime;

-- RLS is row-oriented, so this trigger additionally restricts which
-- channel_conversations columns an operator may change.
CREATE OR REPLACE FUNCTION public.app_guard_channel_conversation_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  assignment_changed boolean;
  assignment_data_changed boolean;
  notes_changed boolean;
  reply_controls_changed boolean;
  other_data_changed boolean;
BEGIN
  IF public.app_is_workspace_automation(OLD.workspace_id)
     OR public.app_is_workspace_automation(NEW.workspace_id) THEN
    RETURN NEW;
  END IF;

  assignment_changed := OLD.assigned_to_user_id IS DISTINCT FROM NEW.assigned_to_user_id;
  assignment_data_changed :=
       assignment_changed
    OR OLD.status IS DISTINCT FROM NEW.status
    OR COALESCE(OLD.metadata->'inbox_priority', '"normal"'::jsonb)
         IS DISTINCT FROM COALESCE(NEW.metadata->'inbox_priority', '"normal"'::jsonb)
    OR COALESCE(OLD.metadata->'inbox_tags', '[]'::jsonb)
         IS DISTINCT FROM COALESCE(NEW.metadata->'inbox_tags', '[]'::jsonb);

  notes_changed :=
    COALESCE(OLD.metadata->'inbox_notes', '[]'::jsonb)
      IS DISTINCT FROM COALESCE(NEW.metadata->'inbox_notes', '[]'::jsonb);

  reply_controls_changed :=
       (NOT assignment_changed AND (
          OLD.ai_paused IS DISTINCT FROM NEW.ai_paused
          OR OLD.last_operator_activity_at IS DISTINCT FROM NEW.last_operator_activity_at
       ))
    OR OLD.last_message_at IS DISTINCT FROM NEW.last_message_at
    OR OLD.unread_count IS DISTINCT FROM NEW.unread_count;

  other_data_changed :=
       (to_jsonb(OLD) - ARRAY[
          'assigned_to_user_id', 'status', 'metadata', 'ai_paused',
          'last_operator_activity_at', 'last_message_at', 'unread_count', 'updated_at'
        ])
       IS DISTINCT FROM
       (to_jsonb(NEW) - ARRAY[
          'assigned_to_user_id', 'status', 'metadata', 'ai_paused',
          'last_operator_activity_at', 'last_message_at', 'unread_count', 'updated_at'
        ])
    OR (COALESCE(OLD.metadata, '{}'::jsonb)
          - ARRAY['inbox_notes', 'inbox_priority', 'inbox_tags'])
       IS DISTINCT FROM
       (COALESCE(NEW.metadata, '{}'::jsonb)
          - ARRAY['inbox_notes', 'inbox_priority', 'inbox_tags']);

  IF other_data_changed THEN
    RAISE EXCEPTION 'Inbox conversation contains fields that cannot be changed by this actor'
      USING ERRCODE = '42501';
  END IF;

  IF assignment_data_changed
     AND NOT public.app_has_inbox_permission(OLD.workspace_id, 'inbox.assign') THEN
    RAISE EXCEPTION 'Inbox assignment permission required'
      USING ERRCODE = '42501';
  END IF;

  IF notes_changed
     AND NOT public.app_has_inbox_permission(OLD.workspace_id, 'inbox.reply') THEN
    RAISE EXCEPTION 'Inbox reply permission required for internal notes'
      USING ERRCODE = '42501';
  END IF;

  IF reply_controls_changed
     AND NOT public.app_has_inbox_permission(OLD.workspace_id, 'inbox.reply')
     AND NOT (assignment_changed
              AND public.app_has_inbox_permission(OLD.workspace_id, 'inbox.assign')) THEN
    RAISE EXCEPTION 'Inbox reply permission required'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS channel_conversations_inbox_permission_guard
  ON public.channel_conversations;
CREATE TRIGGER channel_conversations_inbox_permission_guard
  BEFORE UPDATE ON public.channel_conversations
  FOR EACH ROW
  EXECUTE FUNCTION public.app_guard_channel_conversation_update();

-- Operator retries and delivery confirmations may update only an operator's
-- own outbound message fields. Webhook/automation writes retain their scope.
CREATE OR REPLACE FUNCTION public.app_guard_channel_message_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  target_workspace_id uuid;
BEGIN
  SELECT cc.workspace_id
    INTO target_workspace_id
  FROM public.channel_conversations cc
  WHERE cc.id = OLD.conversation_id;

  IF target_workspace_id IS NULL THEN
    RAISE EXCEPTION 'Inbox conversation not found'
      USING ERRCODE = '42501';
  END IF;

  IF public.app_is_workspace_automation(target_workspace_id) THEN
    RETURN NEW;
  END IF;

  IF NOT public.app_has_inbox_permission(target_workspace_id, 'inbox.reply')
     OR OLD.direction <> 'outbound'
     OR OLD.sender_type <> 'operator'
     OR NEW.direction <> 'outbound'
     OR NEW.sender_type <> 'operator'
     OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR (to_jsonb(OLD) - ARRAY[
          'text_body', 'delivery_status', 'error_message',
          'sent_at', 'occurred_at', 'metadata'
        ]) IS DISTINCT FROM
        (to_jsonb(NEW) - ARRAY[
          'text_body', 'delivery_status', 'error_message',
          'sent_at', 'occurred_at', 'metadata'
        ])
     OR (COALESCE(OLD.metadata, '{}'::jsonb) - 'provider_message_id')
        IS DISTINCT FROM
        (COALESCE(NEW.metadata, '{}'::jsonb) - 'provider_message_id') THEN
    RAISE EXCEPTION 'Only permitted outbound Inbox message updates are allowed'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS channel_messages_inbox_permission_guard
  ON public.channel_messages;
CREATE TRIGGER channel_messages_inbox_permission_guard
  BEFORE UPDATE ON public.channel_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.app_guard_channel_message_update();

-- Replace the broad FOR ALL policies from 0011 with operation-specific rules.
DROP POLICY IF EXISTS channel_conversations_read ON public.channel_conversations;
DROP POLICY IF EXISTS channel_conversations_write ON public.channel_conversations;
DROP POLICY IF EXISTS channel_conversations_inbox_read ON public.channel_conversations;
DROP POLICY IF EXISTS channel_conversations_inbox_insert ON public.channel_conversations;
DROP POLICY IF EXISTS channel_conversations_inbox_update ON public.channel_conversations;
DROP POLICY IF EXISTS channel_conversations_inbox_delete ON public.channel_conversations;

CREATE POLICY channel_conversations_inbox_read
  ON public.channel_conversations
  FOR SELECT
  USING (
    public.app_has_inbox_permission(workspace_id, 'inbox.read')
    OR public.app_is_workspace_automation(workspace_id)
    OR (
      id::text = public.app_current_context()->>'conversation_id'
      AND channel_account_id::text = public.app_current_context()->>'channel_account_id'
    )
  );

CREATE POLICY channel_conversations_inbox_insert
  ON public.channel_conversations
  FOR INSERT
  WITH CHECK (public.app_is_workspace_automation(workspace_id));

CREATE POLICY channel_conversations_inbox_update
  ON public.channel_conversations
  FOR UPDATE
  USING (
    public.app_has_inbox_permission(workspace_id, 'inbox.assign')
    OR public.app_has_inbox_permission(workspace_id, 'inbox.reply')
    OR public.app_is_workspace_automation(workspace_id)
  )
  WITH CHECK (
    public.app_has_inbox_permission(workspace_id, 'inbox.assign')
    OR public.app_has_inbox_permission(workspace_id, 'inbox.reply')
    OR public.app_is_workspace_automation(workspace_id)
  );

CREATE POLICY channel_conversations_inbox_delete
  ON public.channel_conversations
  FOR DELETE
  USING (public.app_can_manage_workspace(workspace_id));

DROP POLICY IF EXISTS channel_messages_scope ON public.channel_messages;
DROP POLICY IF EXISTS channel_messages_inbox_read ON public.channel_messages;
DROP POLICY IF EXISTS channel_messages_inbox_insert ON public.channel_messages;
DROP POLICY IF EXISTS channel_messages_inbox_update ON public.channel_messages;
DROP POLICY IF EXISTS channel_messages_inbox_delete ON public.channel_messages;

CREATE POLICY channel_messages_inbox_read
  ON public.channel_messages
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.channel_conversations cc
      WHERE cc.id = conversation_id
        AND (
          public.app_has_inbox_permission(cc.workspace_id, 'inbox.read')
          OR public.app_is_workspace_automation(cc.workspace_id)
          OR (
            cc.id::text = public.app_current_context()->>'conversation_id'
            AND cc.channel_account_id::text = public.app_current_context()->>'channel_account_id'
          )
        )
    )
  );

CREATE POLICY channel_messages_inbox_insert
  ON public.channel_messages
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.channel_conversations cc
      WHERE cc.id = conversation_id
        AND (
          public.app_is_workspace_automation(cc.workspace_id)
          OR (
            direction = 'outbound'
            AND sender_type = 'operator'
            AND public.app_has_inbox_permission(cc.workspace_id, 'inbox.reply')
          )
        )
    )
  );

CREATE POLICY channel_messages_inbox_update
  ON public.channel_messages
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1
      FROM public.channel_conversations cc
      WHERE cc.id = conversation_id
        AND (
          public.app_is_workspace_automation(cc.workspace_id)
          OR public.app_has_inbox_permission(cc.workspace_id, 'inbox.reply')
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.channel_conversations cc
      WHERE cc.id = conversation_id
        AND (
          public.app_is_workspace_automation(cc.workspace_id)
          OR (
            direction = 'outbound'
            AND sender_type = 'operator'
            AND public.app_has_inbox_permission(cc.workspace_id, 'inbox.reply')
          )
        )
    )
  );

CREATE POLICY channel_messages_inbox_delete
  ON public.channel_messages
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1
      FROM public.channel_conversations cc
      WHERE cc.id = conversation_id
        AND public.app_can_manage_workspace(cc.workspace_id)
    )
  );

COMMENT ON FUNCTION public.app_has_inbox_permission(uuid, text)
  IS 'Workspace-scoped Inbox permission check; legacy operators default to read-only.';
COMMENT ON FUNCTION public.app_guard_channel_conversation_update()
  IS 'Enforces inbox.assign and inbox.reply at column-level for channel conversations.';
COMMENT ON FUNCTION public.app_guard_channel_message_update()
  IS 'Restricts operator message updates to permitted outbound delivery fields.';


-- Legacy conversations are retained as read-only history in the Inbox.
-- Assignment/status updates remain available only to actors with inbox.assign.
CREATE OR REPLACE FUNCTION public.app_has_bot_inbox_permission(
  target_bot_id uuid,
  permission_key text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.bots b
    WHERE b.id = target_bot_id
      AND (
        (
          b.workspace_id IS NOT NULL
          AND public.app_has_inbox_permission(b.workspace_id, permission_key)
        )
        OR (
          b.workspace_id IS NULL
          AND (
            b.owner_id = public.app_current_context()->>'user_id'
            OR public.app_is_super_admin()
          )
        )
      )
  )
$$;

REVOKE ALL ON FUNCTION public.app_has_bot_inbox_permission(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_has_bot_inbox_permission(uuid, text) TO app_preview_runtime;

CREATE OR REPLACE FUNCTION public.app_guard_legacy_conversation_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (to_jsonb(OLD) - ARRAY['status', 'assigned_operator_id', 'updated_at'])
       IS DISTINCT FROM
     (to_jsonb(NEW) - ARRAY['status', 'assigned_operator_id', 'updated_at']) THEN
    RAISE EXCEPTION 'Legacy Inbox history is read-only'
      USING ERRCODE = '42501';
  END IF;

  IF (OLD.status IS DISTINCT FROM NEW.status
      OR OLD.assigned_operator_id IS DISTINCT FROM NEW.assigned_operator_id)
     AND NOT public.app_has_bot_inbox_permission(OLD.bot_id, 'inbox.assign') THEN
    RAISE EXCEPTION 'Inbox assignment permission required'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS conversations_inbox_permission_guard
  ON public.conversations;
CREATE TRIGGER conversations_inbox_permission_guard
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW
  EXECUTE FUNCTION public.app_guard_legacy_conversation_update();

DROP POLICY IF EXISTS conversations_scope ON public.conversations;
DROP POLICY IF EXISTS conversations_inbox_read ON public.conversations;
DROP POLICY IF EXISTS conversations_inbox_update ON public.conversations;

CREATE POLICY conversations_inbox_read
  ON public.conversations
  FOR SELECT
  USING (public.app_has_bot_inbox_permission(bot_id, 'inbox.read'));

CREATE POLICY conversations_inbox_update
  ON public.conversations
  FOR UPDATE
  USING (public.app_has_bot_inbox_permission(bot_id, 'inbox.assign'))
  WITH CHECK (public.app_has_bot_inbox_permission(bot_id, 'inbox.assign'));

DROP POLICY IF EXISTS messages_scope ON public.messages;
DROP POLICY IF EXISTS messages_inbox_read ON public.messages;

CREATE POLICY messages_inbox_read
  ON public.messages
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = conversation_id
        AND public.app_has_bot_inbox_permission(c.bot_id, 'inbox.read')
    )
  );

COMMENT ON FUNCTION public.app_has_bot_inbox_permission(uuid, text)
  IS 'Resolves granular Inbox permissions for legacy bot conversations.';
COMMENT ON FUNCTION public.app_guard_legacy_conversation_update()
  IS 'Keeps legacy Inbox history read-only except assignment and status controls.';
