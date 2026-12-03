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
      const subscription = await client.query(
        `SELECT entitlement_snapshot
           FROM workspace_subscriptions
          WHERE workspace_id=$1
            AND status IN ('trialing','active')
            AND starts_at<=now()
            AND current_period_ends_at>now()
          ORDER BY created_at DESC
          LIMIT 1
          FOR UPDATE`,
        [workspace.id],
      );
      if (!subscription.rowCount) {
        await client.query("ROLLBACK");
        return json(res, 403, { code: "workspace_subscription_inactive", error: "اشتراک یا دوره آزمایشی این فضای کاری فعال نیست." });
      }
      const botCount = await client.query(
        "SELECT count(*)::int AS total FROM bots WHERE workspace_id=$1",
        [workspace.id],
      );
      const maxBots = subscription.rows[0].entitlement_snapshot?.limits?.maxBots ?? 1;
      if (botCount.rows[0].total >= maxBots) {
        await client.query("ROLLBACK");
        return json(res, 403, { code: "workspace_bot_limit_reached", error: "سقف تعداد ربات در اشتراک این فضای کاری تکمیل شده است." });
      }
      const legacy = await client.query(
        `SELECT b.id,b.telegram_bot_id,b.username,b.display_name,b.status,b.webhook_secret_hash,b.connected_at,s.encrypted_token
           FROM bots b
           JOIN bot_secrets s ON s.bot_id=b.id
          WHERE b.id=$1 AND b.owner_id=$2 AND b.workspace_id IS NULL
          FOR UPDATE OF b`,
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
      const legacyBot = legacy.rows[0];
      if (!legacyBot.encrypted_token || !legacyBot.telegram_bot_id) {
        await client.query("ROLLBACK");
        return json(res, 409, { error: "اطلاعات اتصال تلگرام این ربات کامل نیست؛ انتقال انجام نشد." });
      }
      await client.query(
        `INSERT INTO channel_accounts
          (workspace_id,channel,external_account_id,display_name,credentials_ciphertext,webhook_secret_hash,status,connected_at)
         VALUES ($1,'telegram',$2,$3,$4,$5,$6,$7)
         ON CONFLICT (workspace_id,channel,external_account_id) DO NOTHING`,
        [workspace.id,String(legacyBot.telegram_bot_id),legacyBot.display_name,legacyBot.encrypted_token,legacyBot.webhook_secret_hash,legacyBot.status === "active" ? "active" : "paused",legacyBot.connected_at],
      );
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
