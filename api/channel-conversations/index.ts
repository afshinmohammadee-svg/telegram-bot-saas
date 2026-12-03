import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { db, json, requireUser } from "../_lib/server.js";
import { requireWorkspace } from "../_lib/workspace-context.js";
import messagesHandler from "../_lib/routes/channel-conversation-messages.js";
import controlHandler from "../_lib/routes/channel-conversation-control.js";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.query.resource === "messages") return messagesHandler(req,res);
  if (req.query.resource === "control") return controlHandler(req,res);
  try {
    if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
    const user = await requireUser(req, res);
    if (!user) return;
    const workspace = await requireWorkspace(req, res, user.id);
    if (!workspace) return;
    const result = await db.query(
      `SELECT
         c.id,a.channel,c.external_conversation_id,c.status,c.unread_count,c.ai_paused,c.assigned_to_user_id,c.handoff_requested_at,c.handoff_reason,
         c.last_message_at,c.created_at,c.updated_at,
         a.id AS channel_account_id,a.display_name AS account_name,a.status AS account_status,
         p.id AS contact_id,p.external_customer_id,p.username,p.display_name AS contact_name,
         p.avatar_url,p.last_seen_at,
         (SELECT m.text_body FROM channel_messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
       FROM channel_conversations c
       JOIN channel_accounts a ON a.id=c.channel_account_id
       JOIN channel_contacts p ON p.id=c.contact_id
       WHERE c.workspace_id=$1
       ORDER BY c.last_message_at DESC NULLS LAST,c.created_at DESC
       LIMIT 100`,
      [workspace.id],
    );
    return json(res, 200, { conversations: result.rows });
  } catch (error) {
    console.error("channel_conversations_list_error", error instanceof Error ? error.message : "unknown error");
    return json(res, 500, { error: "دریافت مکالمات کانال‌ها ناموفق بود." });
  }
}
