import type { ApiRequest, ApiResponse } from "../server.js";
import { db, decryptToken, json, requireUser, telegram } from "../server.js";
import { ownedWorkspaceBot, requireWorkspace } from "../workspace-context.js";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "DELETE") return json(res, 405, { error: "Method not allowed" });
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const workspace = await requireWorkspace(req, res, user.id);
    if (!workspace) return;
    const rawId = req.query.botId;
    const botId = Array.isArray(rawId) ? rawId[0] : rawId;
    const bot = await ownedWorkspaceBot(user.id, workspace.id, botId);
    if (!bot) return json(res, 404, { error: "ربات پیدا نشد." });
    if (bot.encrypted_token) {
      try { await telegram(decryptToken(bot.encrypted_token), "deleteWebhook", { drop_pending_updates: false }); }
      catch (error) { console.warn("telegram_webhook_remove_failed", error); }
    }
    await db.query("UPDATE bots SET status='disabled', updated_at=now() WHERE id=$1 AND workspace_id=$2", [bot.id, workspace.id]);
    return json(res, 200, { success: true });
  } catch (error) {
    console.error("bot_disable_error", error);
    return json(res, 500, { error: "غیرفعال‌سازی ربات ناموفق بود." });
  }
}
