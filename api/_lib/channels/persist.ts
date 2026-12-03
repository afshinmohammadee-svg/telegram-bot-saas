import type { CanonicalInboundMessage } from "./types.js";

type QueryResult<Row = Record<string, unknown>> = { rows: Row[]; rowCount: number | null };
export type ChannelPersistenceClient = {
  query<Row = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<QueryResult<Row>>;
  release(): void;
};

export async function persistCanonicalInboundMessage(
  connect: () => Promise<ChannelPersistenceClient>,
  event: CanonicalInboundMessage,
): Promise<{ conversationId: string; messageId: string; inserted: boolean }> {
  const client = await connect();
  try {
    await client.query("BEGIN");
    const account = await client.query<{ workspace_id: string; channel: string }>(
      "SELECT workspace_id,channel FROM channel_accounts WHERE id=$1 AND status='active' LIMIT 1",
      [event.accountId],
    );
    if (!account.rows[0] || account.rows[0].channel !== event.channel) {
      throw new Error("Active channel account was not found for this inbound event");
    }
    const workspaceId = account.rows[0].workspace_id;
    const contact = await client.query<{ id: string }>(
      `INSERT INTO channel_contacts
        (workspace_id,channel,external_customer_id,username,display_name,first_name,last_name,language_code,avatar_url,metadata,last_seen_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,now())
       ON CONFLICT (workspace_id,channel,external_customer_id) DO UPDATE SET
         username=COALESCE(EXCLUDED.username,channel_contacts.username),
         display_name=COALESCE(EXCLUDED.display_name,channel_contacts.display_name),
         first_name=COALESCE(EXCLUDED.first_name,channel_contacts.first_name),
         last_name=COALESCE(EXCLUDED.last_name,channel_contacts.last_name),
         language_code=COALESCE(EXCLUDED.language_code,channel_contacts.language_code),
         avatar_url=COALESCE(EXCLUDED.avatar_url,channel_contacts.avatar_url),
         metadata=channel_contacts.metadata || EXCLUDED.metadata,
         last_seen_at=now()
       RETURNING id`,
      [
        workspaceId,event.channel,event.customer.externalId,event.customer.username ?? null,
        event.customer.displayName ?? null,event.customer.firstName ?? null,event.customer.lastName ?? null,
        event.customer.languageCode ?? null,event.customer.avatarUrl ?? null,JSON.stringify(event.customer.metadata ?? {}),
      ],
    );
    const contactId = contact.rows[0]?.id;
    if (!contactId) throw new Error("Could not resolve canonical channel contact");
    const conversation = await client.query<{ id: string }>(
      `INSERT INTO channel_conversations
        (workspace_id,channel_account_id,contact_id,external_conversation_id,last_message_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (channel_account_id,external_conversation_id) DO UPDATE SET
         contact_id=EXCLUDED.contact_id,
         status=CASE WHEN channel_conversations.status='closed' THEN 'open' ELSE channel_conversations.status END,
         updated_at=now()
       RETURNING id`,
      [workspaceId,event.accountId,contactId,event.externalConversationId,event.occurredAt],
    );
    const conversationId = conversation.rows[0]?.id;
    if (!conversationId) throw new Error("Could not resolve canonical channel conversation");
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO channel_messages
        (conversation_id,external_message_id,direction,sender_type,text_body,attachments,metadata,delivery_status,occurred_at)
       VALUES ($1,$2,'inbound','customer',$3,$4::jsonb,$5::jsonb,'received',$6)
       ON CONFLICT (conversation_id,external_message_id) DO NOTHING
       RETURNING id`,
      [
        conversationId,event.externalMessageId,event.text || null,JSON.stringify(event.attachments ?? []),
        JSON.stringify({ ...event.metadata, channel: event.channel, externalAccountId: event.externalAccountId }),
        event.occurredAt,
      ],
    );
    const messageId = inserted.rows[0]?.id;
    if (!messageId) {
      await client.query("COMMIT");
      return { conversationId, messageId: "", inserted: false };
    }
    await client.query(
      "UPDATE channel_conversations SET unread_count=unread_count+1,last_message_at=GREATEST(COALESCE(last_message_at,$2),$2),updated_at=now() WHERE id=$1",
      [conversationId,event.occurredAt],
    );
    await client.query("COMMIT");
    return { conversationId, messageId, inserted: true };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
