import type { ApiRequest, ApiResponse } from "../server.js";
import { bodyOf, db, json, requireUser } from "../server.js";
import { requireWorkspace } from "../workspace-context.js";

const actions = new Set(["take", "release", "handoff", "resume_ai", "close", "reopen"]);

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  const user = await requireUser(req, res);
  if (!user) return;
  const workspace = await requireWorkspace(req, res, user.id);
  if (!workspace) return;
  if (!["owner", "admin", "operator"].includes(workspace.role)) {
    return json(res, 403, { error: "نقش شما اجازه مدیریت مکالمه‌ها را ندارد." });
  }

  const body = bodyOf(req);
  const conversationId = typeof body.conversationId === "string" ? body.conversationId.trim() : "";
  const action = typeof body.action === "string" ? body.action.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!/^[0-9a-f-]{36}$/i.test(conversationId) || !actions.has(action)) {
    return json(res, 400, { error: "درخواست تغییر وضعیت مکالمه معتبر نیست." });
  }

  try {
    const found = await db.query(
      "SELECT id,status,assigned_to_user_id,ai_paused FROM channel_conversations WHERE id=$1 AND workspace_id=$2 LIMIT 1",
      [conversationId, workspace.id],
    );
    if (!found.rows[0]) return json(res, 404, { error: "مکالمه در این فضای کاری پیدا نشد." });

    const updates: Record<string, { sql: string; values: unknown[] }> = {
      take: {
        sql: `UPDATE channel_conversations
                 SET assigned_to_user_id=$3,status='open',ai_paused=true,
                     last_operator_activity_at=now(),updated_at=now()
               WHERE id=$1 AND workspace_id=$2
               RETURNING id,status,assigned_to_user_id,ai_paused,handoff_requested_at,handoff_reason`,
        values: [conversationId, workspace.id, user.id],
      },
      release: {
        sql: `UPDATE channel_conversations
                 SET assigned_to_user_id=NULL,status='open',ai_paused=true,
                     last_operator_activity_at=now(),updated_at=now()
               WHERE id=$1 AND workspace_id=$2
               RETURNING id,status,assigned_to_user_id,ai_paused,handoff_requested_at,handoff_reason`,
        values: [conversationId, workspace.id],
      },
      handoff: {
        sql: `UPDATE channel_conversations
                 SET assigned_to_user_id=$3,status='pending',ai_paused=true,
                     handoff_requested_at=COALESCE(handoff_requested_at,now()),
                     handoff_reason=NULLIF($4,''),
                     last_operator_activity_at=now(),updated_at=now()
               WHERE id=$1 AND workspace_id=$2
               RETURNING id,status,assigned_to_user_id,ai_paused,handoff_requested_at,handoff_reason`,
        values: [conversationId, workspace.id, user.id, reason],
      },
      resume_ai: {
        sql: `UPDATE channel_conversations
                 SET assigned_to_user_id=NULL,status='open',ai_paused=false,
                     handoff_requested_at=NULL,handoff_reason=NULL,
                     last_operator_activity_at=now(),updated_at=now()
               WHERE id=$1 AND workspace_id=$2
               RETURNING id,status,assigned_to_user_id,ai_paused,handoff_requested_at,handoff_reason`,
        values: [conversationId, workspace.id],
      },
      close: {
        sql: `UPDATE channel_conversations
                 SET status='closed',ai_paused=true,
                     last_operator_activity_at=now(),updated_at=now()
               WHERE id=$1 AND workspace_id=$2
               RETURNING id,status,assigned_to_user_id,ai_paused,handoff_requested_at,handoff_reason`,
        values: [conversationId, workspace.id],
      },
      reopen: {
        sql: `UPDATE channel_conversations
                 SET status='open',ai_paused=true,
                     last_operator_activity_at=now(),updated_at=now()
               WHERE id=$1 AND workspace_id=$2
               RETURNING id,status,assigned_to_user_id,ai_paused,handoff_requested_at,handoff_reason`,
        values: [conversationId, workspace.id],
      },
    };

    const selected = updates[action];
    const result = await db.query(selected.sql, selected.values);
    return json(res, 200, { success: true, conversation: result.rows[0] });
  } catch (error) {
    console.error("channel_conversation_control_error", error instanceof Error ? error.message : "unknown error");
    return json(res, 500, { error: "تغییر وضعیت مکالمه ناموفق بود." });
  }
}
