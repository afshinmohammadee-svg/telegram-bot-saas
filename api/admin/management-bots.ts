import { createHmac } from "node:crypto";
import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { db, decryptToken, encryptToken, encryptionKey, json, requireUser, sha256 } from "../_lib/server.js";
import { runtimeEnv } from "../_lib/cloudflare-context.js";

type Platform = "telegram" | "bale" | "rubika";
type PublicIntegration = {
  platform: Platform;
  configured: boolean;
  bot: { id: string | null; username: string | null; firstName: string | null } | null;
  status: string;
  webhookConfigured: boolean;
  lastError: string | null;
  connectedAt: string | null;
  source: string | null;
};
const platforms: Platform[] = ["telegram", "bale", "rubika"];

function webhookSecret(platform: Platform, token: string) {
  return createHmac("sha256", encryptionKey()).update("central-management-bot:" + platform + ":" + token).digest("base64url");
}

async function callBot(platform: Platform, token: string, method: string, payload: Record<string, unknown> = {}) {
  const url = platform === "telegram"
    ? `https://api.telegram.org/bot${token}/${method}`
    : platform === "bale"
      ? `https://tapi.bale.ai/bot${token}/${method}`
      : `https://botapi.rubika.ir/v3/${token}/${method}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new Error(`پاسخ سرویس ${platform} ناموفق بود (${response.status}).`);
  if (platform === "rubika") {
    if (data.status !== "OK") throw new Error(String(data.status_det ?? data.status ?? "توکن روبیکا معتبر نیست."));
    return data.data as Record<string, unknown>;
  }
  if (data.ok !== true) throw new Error(String(data.description ?? "توکن ربات معتبر نیست."));
  return data.result as Record<string, unknown>;
}

function identityOf(platform: Platform, raw: Record<string, unknown>) {
  const value = platform === "rubika" && raw.bot && typeof raw.bot === "object"
    ? raw.bot as Record<string, unknown>
    : raw;
  return {
    id: String(value.id ?? value.bot_id ?? ""),
    username: typeof value.username === "string" ? value.username : null,
    firstName: typeof value.first_name === "string" ? value.first_name : typeof value.name === "string" ? value.name : typeof value.bot_title === "string" ? value.bot_title : null,
  };
}

function publicIntegration(row: Record<string, unknown>): PublicIntegration {
  return {
    platform: String(row.platform) as Platform,
    configured: true,
    bot: {
      id: row.bot_external_id == null ? null : String(row.bot_external_id),
      username: row.bot_username == null ? null : String(row.bot_username),
      firstName: row.bot_first_name == null ? null : String(row.bot_first_name),
    },
    status: String(row.status ?? "connected"),
    webhookConfigured: row.status === "active" && Boolean(row.webhook_url),
    lastError: row.last_error == null ? null : String(row.last_error),
    connectedAt: row.connected_at == null ? null : String(row.connected_at),
    source: "database",
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const actor = await requireUser(req, res);
    if (!actor) return;
    if (actor.role !== "super_admin") return json(res, 403, { error: "دسترسی مدیر کل لازم است." });

    if (req.method === "GET") {
      const result = await db.query(
        `SELECT platform,bot_external_id,bot_username,bot_first_name,status,webhook_url,last_error,connected_at
           FROM central_bot_integrations ORDER BY platform`,
      );
      const byPlatform = new Map<string, PublicIntegration>(result.rows.map((row: Record<string, unknown>) => [String(row.platform), publicIntegration(row)] as const));
      // Keep the existing Cloudflare secret usable until the administrator replaces it from this panel.
      if (!byPlatform.has("telegram")) {
        const legacyToken = runtimeEnv("MANAGEMENT_BOT_TOKEN");
        if (legacyToken) {
          try {
            const raw = await callBot("telegram", legacyToken, "getMe");
            const bot = identityOf("telegram", raw);
            const info = await callBot("telegram", legacyToken, "getWebhookInfo").catch(() => ({} as Record<string, unknown>)) as Record<string, unknown>;
            byPlatform.set("telegram", {
              platform: "telegram", configured: true, bot,
              status: "connected", webhookConfigured: Boolean(info.url),
              lastError: null, connectedAt: null, source: "environment",
            });
          } catch {
            byPlatform.set("telegram", {
              platform: "telegram", configured: true, bot: null,
              status: "error", webhookConfigured: false,
              lastError: "توکن قدیمی تلگرام در Cloudflare قابل اعتبارسنجی نیست.",
              connectedAt: null, source: "environment",
            });
          }
        }
      }
      return json(res, 200, {
        integrations: platforms.map((platform) => byPlatform.get(platform) ?? {
          platform, configured: false, bot: null, status: "not_configured",
          webhookConfigured: false, lastError: null, connectedAt: null, source: null,
        }),
      });
    }

    const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
    const platform = String(body.platform ?? "") as Platform;
    if (!platforms.includes(platform)) return json(res, 400, { error: "سکوی پیام‌رسان معتبر نیست." });

    if (req.method === "PUT") {
      const token = typeof body.token === "string" ? body.token.trim() : "";
      if (token.length < 8 || token.length > 512) return json(res, 400, { error: "توکن واردشده معتبر نیست." });
      const rawIdentity = await callBot(platform, token, "getMe");
      const bot = identityOf(platform, rawIdentity);
      if (!bot.id) return json(res, 502, { error: "سرویس پیام‌رسان شناسه ربات را برنگرداند." });
      const secret = webhookSecret(platform, token);
      const saved = await db.query(
        `INSERT INTO central_bot_integrations
          (platform,encrypted_token,bot_external_id,bot_username,bot_first_name,webhook_secret_hash,webhook_url,status,last_error,connected_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,NULL,'connected',NULL,now(),now())
         ON CONFLICT (platform) DO UPDATE SET
          encrypted_token=EXCLUDED.encrypted_token,
          bot_external_id=EXCLUDED.bot_external_id,
          bot_username=EXCLUDED.bot_username,
          bot_first_name=EXCLUDED.bot_first_name,
          webhook_secret_hash=EXCLUDED.webhook_secret_hash,
          webhook_url=NULL,status='connected',last_error=NULL,connected_at=now(),updated_at=now()
         RETURNING platform,bot_external_id,bot_username,bot_first_name,status,webhook_url,last_error,connected_at`,
        [platform, encryptToken(token), bot.id, bot.username, bot.firstName, sha256(secret)],
      );
      return json(res, 200, { success: true, integration: publicIntegration(saved.rows[0]) });
    }

    if (req.method === "POST") {
      const stored = await db.query("SELECT encrypted_token FROM central_bot_integrations WHERE platform=$1", [platform]);
      if (!stored.rowCount) return json(res, 404, { error: "ابتدا توکن این ربات را ذخیره و اعتبارسنجی کن." });
      const token = decryptToken(stored.rows[0].encrypted_token);
      const secret = webhookSecret(platform, token);
      const base = runtimeEnv("APP_URL");
      let appUrl: URL;
      try { appUrl = new URL(base ?? ""); } catch { return json(res, 503, { error: "APP_URL معتبر در Cloudflare تنظیم نشده است." }); }
      if (appUrl.protocol !== "https:" || !appUrl.hostname.endsWith(".workers.dev")) {
        return json(res, 503, { error: "نشانی امن Cloudflare Worker برای وبهوک تنظیم نشده است." });
      }
      const webhookUrl = new URL(
        platform === "telegram"
          ? "/api/telegram/management-webhook"
          : `/api/management/webhook/${platform}/${secret}`,
        appUrl,
      ).toString();
      if (platform === "telegram") {
        await callBot(platform, token, "setWebhook", {
          url: webhookUrl, secret_token: secret,
          allowed_updates: ["message"],
          drop_pending_updates: false,
        });
      } else if (platform === "bale") {
        await callBot(platform, token, "setWebhook", { url: webhookUrl });
      } else {
        await callBot(platform, token, "updateBotEndpoints", { url: webhookUrl, type: "ReceiveUpdate" });
      }
      const result = await db.query(
        `UPDATE central_bot_integrations SET webhook_url=$2,status='active',last_error=NULL,updated_at=now()
          WHERE platform=$1
          RETURNING platform,bot_external_id,bot_username,bot_first_name,status,webhook_url,last_error,connected_at`,
        [platform, webhookUrl],
      );
      return json(res, 200, { success: true, integration: publicIntegration(result.rows[0]) });
    }

    return json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error("admin_central_bots_error", error);
    return json(res, 502, { error: error instanceof Error ? error.message : "عملیات ربات مرکزی ناموفق بود." });
  }
}
