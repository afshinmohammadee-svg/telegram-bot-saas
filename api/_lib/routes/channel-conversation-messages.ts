import type { ApiRequest, ApiResponse } from "../server.js";
import { bodyOf, db, decryptToken, json, requireUser, telegram } from "../server.js";
import { activeWorkspaceSubscription, requireWorkspace } from "../workspace-context.js";
import { createTelegramAdapter } from "../channels/telegram.js";
import { createInstagramAdapter, instagramFetchTransport, type InstagramCredentials } from "../channels/instagram.js";

type ConversationAccount = {
  id: string;
  workspace_id: string;
  channel: "telegram" | "instagram" | "bale";
  external_account_id: string;
  external_conversation_id: string;
  credentials_ciphertext: string;
  status: string;
  account_status: string;
};

const telegramAdapter = createTelegramAdapter((token, method, payload) =>
  telegram<{ message_id: number; date?: number }>(token, method, payload),
);
const instagramAdapter = createInstagramAdapter(instagramFetchTransport);

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const user = await requireUser(req, res);
  if (!user) return;
  const workspace = await requireWorkspace(req, res, user.id);
  if (!workspace) return;
  const conversationIdRaw = req.query.conversationId;
  const conversationId = Array.isArray(conversationIdRaw) ? conversationIdRaw[0] : conversationIdRaw;
  if (!conversationId || !/^[0-9a-f-]{36}$/i.test(conversationId)) {
    return json(res, 400, { error: "شناسه مکالمه معتبر نیست." });
  }

  try {
    if (req.method === "GET") {
      const result = await db.query(
        `SELECT m.id,m.external_message_id,m.direction,m.sender_type,m.text_body,m.attachments,
                m.metadata,m.delivery_status,m.error_message,m.occurred_at,m.sent_at,m.created_at
           FROM (
             SELECT m.*
               FROM channel_messages m
               JOIN channel_conversations c ON c.id=m.conversation_id
              WHERE c.id=$1 AND c.workspace_id=$2
              ORDER BY m.created_at DESC
              LIMIT 100
           ) m
          ORDER BY m.created_at ASC`,
        [conversationId,workspace.id],
      );
      await db.query(
        "UPDATE channel_conversations SET unread_count=0,updated_at=now() WHERE id=$1 AND workspace_id=$2",
        [conversationId,workspace.id],
      );
      return json(res, 200, { messages: result.rows });
    }
    if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
    if (!await activeWorkspaceSubscription(workspace.id)) {
      return json(res, 403, { code: "workspace_subscription_inactive", error: "اشتراک یا دوره آزمایشی این فضای کاری فعال نیست." });
    }

    const body = bodyOf(req);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const clientMessageId = typeof body.clientMessageId === "string" ? body.clientMessageId.trim() : "";
    if (!text || text.length > 4096) return json(res, 400, { error: "متن پیام باید بین ۱ تا ۴۰۹۶ نویسه باشد." });
    if (!/^[0-9a-f-]{36}$/i.test(clientMessageId)) return json(res, 400, { error: "شناسه یکتای پیام معتبر نیست." });

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<ConversationAccount>(
        `SELECT c.id,c.workspace_id,c.external_conversation_id,a.channel,a.external_account_id,
                a.credentials_ciphertext,a.status AS account_status
           FROM channel_conversations c
           JOIN channel_accounts a ON a.id=c.channel_account_id
          WHERE c.id=$1 AND c.workspace_id=$2
          FOR UPDATE OF c`,
        [conversationId,workspace.id],
      );
      const account = found.rows[0];
      if (!account) {
        await client.query("ROLLBACK");
        return json(res, 404, { error: "مکالمه در این فضای کاری پیدا نشد." });
      }
      if (account.account_status !== "active") {
        await client.query("ROLLBACK");
        return json(res, 409, { error: "کانال مقصد فعال نیست." });
      }
      const existing = await client.query(
        `SELECT id,external_message_id,delivery_status
           FROM channel_messages
          WHERE conversation_id=$1 AND metadata->>'clientMessageId'=$2
          LIMIT 1`,
        [conversationId,clientMessageId],
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        return json(res, 200, { success: true, duplicate: true, message: existing.rows[0] });
      }

      const queued = await client.query<{ id: string }>(
        `INSERT INTO channel_messages
          (conversation_id,external_message_id,direction,sender_type,text_body,metadata,delivery_status)
         VALUES ($1,$2,'outbound','operator',$3,$4::jsonb,'queued')
         RETURNING id`,
        [conversationId,`client:${clientMessageId}`,text,JSON.stringify({ clientMessageId })],
      );
      const queuedId = queued.rows[0]?.id;
      if (!queuedId) throw new Error("Could not queue outbound channel message");

      let receipt: { externalMessageId: string; acceptedAt: string; metadata: Record<string, unknown> };
      try {
        if (account.channel === "telegram") {
          receipt = await telegramAdapter.sendMessage(
            { botToken: decryptToken(account.credentials_ciphertext) },
            { externalConversationId: account.external_conversation_id, text },
          );
        } else if (account.channel === "instagram") {
          const credentials = JSON.parse(decryptToken(account.credentials_ciphertext)) as InstagramCredentials;
          receipt = await instagramAdapter.sendMessage(credentials, {
            externalConversationId: account.external_conversation_id,
            text,
          });
        } else {
          await client.query("ROLLBACK");
          return json(res, 501, { error: "ارسال پیام برای این کانال هنوز پیاده‌سازی نشده است." });
        }
      } catch (deliveryError) {
        const reason = deliveryError instanceof Error ? deliveryError.message.slice(0, 500) : "Channel delivery failed";
        await client.query(
          "UPDATE channel_messages SET delivery_status='failed',error_message=$2 WHERE id=$1",
          [queuedId,reason],
        );
        await client.query("COMMIT");
        return json(res, 502, { error: "ارسال پیام به کانال ناموفق بود.", deliveryStatus: "failed" });
      }

      const inserted = await client.query(
        `UPDATE channel_messages
            SET external_message_id=$2,metadata=metadata || $3::jsonb,
                delivery_status='sent',occurred_at=$4,sent_at=$4
          WHERE id=$1
          RETURNING id,external_message_id,direction,sender_type,text_body,delivery_status,sent_at,created_at`,
        [queuedId,receipt.externalMessageId,JSON.stringify(receipt.metadata),receipt.acceptedAt],
      );
      await client.query(
        `UPDATE channel_conversations
            SET last_message_at=$2,assigned_to_user_id=$3,ai_paused=true,
                last_operator_activity_at=now(),status='open',updated_at=now()
          WHERE id=$1 AND workspace_id=$4`,
        [conversationId,receipt.acceptedAt,user.id,workspace.id],
      );
      await client.query("COMMIT");
      return json(res, 201, { success: true, message: inserted.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("channel_conversation_messages_error", error instanceof Error ? error.message : "unknown error");
    return json(res, 502, { error: "ارسال یا دریافت پیام کانال ناموفق بود." });
  }
}
