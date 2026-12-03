import type { ApiRequest, ApiResponse } from "../server.js";
import { bodyOf, db, json, requireUser } from "../server.js";
import { requireWorkspace } from "../workspace-context.js";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const workspace = await requireWorkspace(req, res, user.id);
    if (!workspace) return;
    if (workspace.role !== "owner" && workspace.role !== "admin") {
      return json(res, 403, { error: "فقط مالک یا مدیر فضای کاری می‌تواند ربات قدیمی را منتقل کند." });
    }

    if (req.method === "GET") {
      const result = await db.query(
        `SELECT id,telegram_bot_id,username,display_name,status,created_at
           FROM bots
          WHERE owner_id=$1 AND workspace_id IS NULL
          ORDER BY created_at DESC`,
        [user.id],
      );
      return json(res, 200, { bots: result.rows });
    }

    if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
    const rawBotId = bodyOf(req).botId;
    const botId = typeof rawBotId === "string" ? rawBotId.trim() : "";
    if (!/^[0-9a-f-]{36}$/i.test(botId)) return json(res, 400, { error: "شناسه ربات معتبر نیست." });

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const legacy = await client.query(
        `SELECT id,username,display_name,status
           FROM bots
          WHERE id=$1 AND owner_id=$2 AND workspace_id IS NULL
          FOR UPDATE`,
        [botId, user.id],
      );
      if (!legacy.rowCount) {
        const current = await client.query("SELECT workspace_id FROM bots WHERE id=$1 AND owner_id=$2", [botId, user.id]);
        await client.query("ROLLBACK");
        if (!current.rowCount) return json(res, 404, { error: "ربات متعلق به این حساب پیدا نشد." });
        return json(res, 409, { error: "این ربات قبلاً به یک فضای کاری متصل شده است." });
      }

      const assigned = await client.query(
        `UPDATE bots
            SET workspace_id=$1,updated_at=now()
          WHERE id=$2 AND owner_id=$3 AND workspace_id IS NULL
          RETURNING id,username,display_name,status`,
        [workspace.id, botId, user.id],
      );
      if (!assigned.rowCount) {
        await client.query("ROLLBACK");
        return json(res, 409, { error: "ربات هم‌زمان به فضای کاری دیگری متصل شده است." });
      }
      await client.query(
        `INSERT INTO audit_logs(actor_user_id,target_user_id,action,metadata)
         VALUES($1,$1,'bot.legacy_assigned_to_workspace',$2::jsonb)`,
        [user.id, JSON.stringify({ botId, workspaceId: workspace.id })],
      );
      await client.query("COMMIT");
      return json(res, 200, { success: true, bot: assigned.rows[0], workspaceId: workspace.id });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("legacy_bot_assignment_error", error instanceof Error ? error.message : "unknown error");
    return json(res, 500, { error: "اتصال ربات قدیمی به فضای کاری ناموفق بود." });
  }
}
