import menuHandler from "../bot-menus.js";
import menuAppearanceHandler from "../bot-menu-appearance.js";
import { randomBytes } from "node:crypto";
import type { ApiRequest, ApiResponse } from "../server.js";
import { db, bodyOf, decryptToken, encryptToken, json, requireUser, sha256, telegram } from "../server.js";
import { runtimeEnv } from "../cloudflare-context.js";
import { ownedWorkspaceBot, requireWorkspace } from "../workspace-context.js";

type TelegramMe = { id: number; username?: string; first_name?: string };

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.query.resource === "menus") return menuHandler(req,res);
    if (req.query.resource === "menu-appearance") return menuAppearanceHandler(req,res);
    const user = await requireUser(req, res);
    if (!user) return;
    const workspace = await requireWorkspace(req, res, user.id);
    if (!workspace) return;
    if (req.method === "POST" && req.query.resource === "webhook-reconnect") {
      const isPreview = runtimeEnv("DEPLOY_ENV") === "preview";
      if (!isPreview) return json(res, 403, { error: "ثبت دوباره وبهوک فقط از نسخه آزمایشی مجاز است." });
      const rawBotId = bodyOf(req).botId;
      const botId = typeof rawBotId === "string" ? rawBotId : "";
      if (!botId) return json(res, 400, { error: "شناسه ربات الزامی است." });
      const bot = await ownedWorkspaceBot(user.id, workspace.id, botId);
      if (!bot || !bot.encrypted_token) return json(res, 404, { error: "ربات موردنظر پیدا نشد." });
      if (bot.status !== "active") return json(res, 409, { error: "ربات غیرفعال است." });
      if (runtimeEnv("ALLOW_PREVIEW_TELEGRAM_WEBHOOK") !== "true") return json(res, 403, { error: "اتصال وبهوک در پیش‌نمایش فعال نشده است." });
      const appUrl = (runtimeEnv("APP_URL") || runtimeEnv("BETTER_AUTH_URL") || "").replace(/\/$/, "");
      if (!appUrl.startsWith("https://")) return json(res, 500, { error: "نشانی امن برنامه روی سرور تنظیم نشده است." });
      const token = decryptToken(bot.encrypted_token);
      const current = await telegram<{ url?: string }>(token, "getWebhookInfo");
      if (!current.url) return json(res, 409, { error: "وبهوک فعلی این ربات روی نسخه آزمایشی ثبت نشده است؛ برای جلوگیری از تغییر اتصال اصلی، اقدامی انجام نشد." });
      let currentUrl: URL;
      try { currentUrl = new URL(current.url); } catch { return json(res, 409, { error: "نشانی وبهوک فعلی معتبر نیست؛ تغییری انجام نشد." }); }
      const configured = new URL(appUrl);
      const alreadyOnPreview = currentUrl.host === configured.host &&
        currentUrl.pathname === "/api/telegram/webhook" &&
        currentUrl.searchParams.get("botId") === botId;
      // Preview may only reconnect this bot when its webhook already targets this exact Worker route and bot id.
      if (!alreadyOnPreview) return json(res, 409, { error: "این ربات به نشانی دیگری متصل است؛ وبهوک تغییر داده نشد." });
      const webhookUrl = new URL(appUrl + "/api/telegram/webhook");
      webhookUrl.searchParams.set("botId", botId);
      const webhookSecret = randomBytes(32).toString("hex");
      const previousSecretHash = bot.webhook_secret_hash;
      await db.query("UPDATE bots SET webhook_secret_hash=$1 WHERE id=$2 AND workspace_id=$3", [sha256(webhookSecret), botId, workspace.id]);
      try {
        await telegram(token, "setWebhook", { url: webhookUrl.toString(), secret_token: webhookSecret, allowed_updates: ["message", "edited_message", "callback_query"], drop_pending_updates: false });
      } catch (error) {
        await db.query("UPDATE bots SET webhook_secret_hash=$1 WHERE id=$2 AND workspace_id=$3", [previousSecretHash, botId, workspace.id]);
        throw error;
      }
      return json(res, 200, { success: true, message: "وبهوک ربات در نسخه آزمایشی دوباره ثبت شد." });
    }
    if (req.method === "GET" && req.query.resource === "webhook-status") {
      const rawBotId = req.query.botId;
      const botId = Array.isArray(rawBotId) ? rawBotId[0] : rawBotId;
      const bot = await ownedWorkspaceBot(user.id, workspace.id, botId);
      if (!bot || !bot.encrypted_token) return json(res, 404, { error: "ربات موردنظر پیدا نشد." });
      const info = await telegram<{
        url?: string;
        pending_update_count?: number;
        ip_address?: string;
        last_error_date?: number;
        last_error_message?: string;
        max_connections?: number;
        allowed_updates?: string[];
        has_custom_certificate?: boolean;
      }>(decryptToken(bot.encrypted_token), "getWebhookInfo");
      let webhookHost: string | null = null;
      let webhookPath: string | null = null;
      if (info.url) {
        try {
          const parsed = new URL(info.url);
          webhookHost = parsed.host;
          webhookPath = parsed.pathname;
        } catch { /* Never return an unparsed webhook URL. */ }
      }
      return json(res, 200, {
        bot: { id: bot.id, username: bot.username, status: bot.status },
        webhook: {
          configured: Boolean(info.url),
          host: webhookHost,
          path: webhookPath,
          pending_update_count: info.pending_update_count ?? 0,
          ip_address: info.ip_address ?? null,
          last_error_date: info.last_error_date ?? null,
          last_error_message: info.last_error_message ?? null,
          max_connections: info.max_connections ?? null,
          allowed_updates: info.allowed_updates ?? null,
          has_custom_certificate: info.has_custom_certificate ?? false,
        },
      });
    }
    if (req.method === "GET") {
      const result = await db.query(
        "SELECT id, username, display_name, status, last_error, connected_at, created_at FROM bots WHERE workspace_id=$1 ORDER BY created_at DESC",
        [workspace.id],
      );
      return json(res, 200, { bots: result.rows });
    }
    if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

    const token = String(bodyOf(req).token ?? "").trim();
    if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(token)) return json(res, 400, { error: "ساختار توکن ربات معتبر نیست." });

    const me = await telegram<TelegramMe>(token, "getMe");
    const botId = crypto.randomUUID();
    const webhookSecret = randomBytes(32).toString("hex");
    const isPreview = runtimeEnv("DEPLOY_ENV") === "preview";
    if (isPreview && runtimeEnv("ALLOW_PREVIEW_TELEGRAM_WEBHOOK") !== "true") {
      return json(res, 403, { error: "اتصال ربات در پیش‌نمایش هنوز فعال نشده است." });
    }
    const appUrl = (runtimeEnv("APP_URL") || runtimeEnv("BETTER_AUTH_URL") || "").replace(/\/$/, "");
    if (!appUrl.startsWith("https://")) return json(res, 500, { error: "نشانی امن برنامه روی سرور تنظیم نشده است." });
    const webhookUrl = new URL(`${appUrl}/api/telegram/webhook`);
    webhookUrl.searchParams.set("botId", botId);

    if (isPreview) {
      const webhookInfo = await telegram<{ url?: string }>(token, "getWebhookInfo");
      if (webhookInfo.url) {
        // A newly connected bot must never take over an existing Telegram webhook,
        // even when that webhook happens to use this same Preview hostname.
        return json(res, 409, { error: "این ربات از قبل وبهوک دارد. برای جلوگیری از قطع اتصال قبلی، وبهوک تغییر داده نشد؛ از یک ربات آزمایشی تازه استفاده کن." });
      }
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      // Serialize bot creation/import against the workspace's active subscription row.
      const lockedSubscription = await client.query(
        `SELECT id,entitlement_snapshot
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
      if (!lockedSubscription.rowCount) {
        await client.query("ROLLBACK");
        return json(res, 403, { code: "workspace_subscription_inactive", error: "اشتراک یا دوره آزمایشی این فضای کاری فعال نیست." });
      }
      const currentBotCount = await client.query(
        "SELECT count(*)::int AS total FROM bots WHERE workspace_id=$1",
        [workspace.id],
      );
      const maxBots = lockedSubscription.rows[0].entitlement_snapshot?.limits?.maxBots ?? 1;
      if (currentBotCount.rows[0].total >= maxBots) {
        await client.query("ROLLBACK");
        return json(res, 403, { code: "workspace_bot_limit_reached", error: "سقف تعداد ربات در اشتراک این فضای کاری تکمیل شده است." });
      }
      await client.query(
        `INSERT INTO bots (id, owner_id, workspace_id, telegram_bot_id, username, display_name, webhook_secret_hash, status, connected_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'active',now())`,
        [botId, user.id, workspace.id, me.id, me.username ?? null, me.first_name ?? null, sha256(webhookSecret)],
      );
      const encryptedToken = encryptToken(token);
      await client.query(
        "INSERT INTO bot_secrets (bot_id, encrypted_token) VALUES ($1,$2)",
        [botId, encryptedToken],
      );
      await client.query(
        `INSERT INTO channel_accounts
          (workspace_id,channel,external_account_id,display_name,credentials_ciphertext,webhook_secret_hash,status,connected_at)
         VALUES ($1,'telegram',$2,$3,$4,$5,'active',now())
         ON CONFLICT (workspace_id,channel,external_account_id) DO UPDATE SET
           display_name=EXCLUDED.display_name,
           credentials_ciphertext=EXCLUDED.credentials_ciphertext,
           webhook_secret_hash=EXCLUDED.webhook_secret_hash,
           status='active',
           updated_at=now()`,
        [workspace.id,String(me.id),me.first_name ?? null,encryptedToken,sha256(webhookSecret)],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    try {
      await telegram(token, "setWebhook", {
        url: webhookUrl.toString(),
        secret_token: webhookSecret,
        allowed_updates: ["message", "edited_message", "callback_query"],
        drop_pending_updates: false,
      });
    } catch (error) {
      await db.query("DELETE FROM bots WHERE id=$1 AND workspace_id=$2", [botId, workspace.id]);
      return json(res, 502, { error: "ربات اعتبارسنجی شد اما ثبت webhook ناموفق بود. می‌توانی دوباره تلاش کنی یا با پشتیبانی تماس بگیری." });
    }
    return json(res, 201, { bot: { id: botId, username: me.username ?? null, display_name: me.first_name ?? null, status: "active" } });
  } catch (error) {
    console.error("bots_api_error", error);
    const message = error instanceof Error ? error.message : "";
    if (message.toLowerCase().includes("telegram") || message.toLowerCase().includes("token") || message.toLowerCase().includes("unauthorized")) {
      return json(res, 400, { error: "توکن معتبر نیست یا تلگرام آن را نپذیرفت. توکن BotFather را بررسی کن." });
    }
    return json(res, 500, { error: "عملیات ربات انجام نشد." });
  }
}
