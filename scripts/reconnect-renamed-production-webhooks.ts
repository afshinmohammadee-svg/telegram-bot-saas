import { createHash, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Pool } from "pg";

const DATABASE_URL = process.env.TARGET_DATABASE_URL || process.env.DATABASE_URL;
const ENCRYPTION_KEY = process.env.BOT_TOKEN_ENCRYPTION_KEY;
const APP_URL = "https://bimerobot.up.railway.app";
const EXPECTED_BOT_IDS = new Set([
  "fe14615b-1239-44ba-a885-b8c8c815abdf5",
  "797ec808-d42c-4939-b451-8b8c815abdf5",
]);
const ALLOWED_CURRENT_HOSTS = new Set([
  "telegram-bot-saas-app-preview.up.railway.app",
  "telegram-bot-saas-app-ggr7-production.up.railway.app",
  "bimerobot.up.railway.app",
  "telegram-bot-saas-git-feat-license-customer-menu-a5fd88-afshin7.vercel.app",
]);

if (!DATABASE_URL || !ENCRYPTION_KEY) {
  console.error("Missing TARGET_DATABASE_URL or BOT_TOKEN_ENCRYPTION_KEY.");
  process.exitCode = 1;
} else {
  const key = /^[a-f0-9]{64}$/i.test(ENCRYPTION_KEY)
    ? Buffer.from(ENCRYPTION_KEY, "hex")
    : Buffer.from(ENCRYPTION_KEY, "base64").length === 32
      ? Buffer.from(ENCRYPTION_KEY, "base64")
      : createHash("sha256").update(ENCRYPTION_KEY, "utf8").digest();

  function decryptToken(payload: string): string {
    const [version, iv, tag, data] = payload.split(".");
    if (version !== "v1" || !iv || !tag || !data) throw new Error("Unsupported encrypted token format");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  }

  function sha256(value: string) {
    return createHash("sha256").update(value).digest("hex");
  }

  async function telegram<T>(token: string, method: string, payload: Record<string, unknown> = {}): Promise<T> {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json() as { ok?: boolean; result?: T };
    if (!response.ok || !result.ok) throw new Error(`Telegram ${method} failed (HTTP ${response.status})`);
    return result.result as T;
  }

  type BotRow = {
    id: string;
    telegram_bot_id: string;
    username: string | null;
    status: string;
    encrypted_token: string;
    webhook_secret_hash: string;
  };

  const pool = new Pool({ connectionString: DATABASE_URL, max: 2, connectionTimeoutMillis: 10000 });
  const apply = process.argv.includes("--apply");

  try {
    const dbInfo = await pool.query("SELECT current_database() AS name");
    if (dbInfo.rows[0]?.name !== "telegram_saas") {
      throw new Error("Target database name is not telegram_saas; refusing to continue.");
    }

    const result = await pool.query<BotRow>(
      `SELECT b.id, b.telegram_bot_id::text, b.username, b.status, b.webhook_secret_hash,
              s.encrypted_token
         FROM bots b
         JOIN bot_secrets s ON s.bot_id = b.id
        WHERE b.id = ANY($1::uuid[])
        ORDER BY b.id`,
      [[...EXPECTED_BOT_IDS]],
    );

    if (result.rowCount !== EXPECTED_BOT_IDS.size ||
        new Set(result.rows.map((row) => row.id)).size !== EXPECTED_BOT_IDS.size) {
      throw new Error("Expected exactly the two migrated Production bots with encrypted tokens; refusing to continue.");
    }

    const prepared: Array<{ bot: BotRow; token: string; webhookUrl: string }> = [];
    for (const bot of result.rows) {
      if (bot.status !== "active") throw new Error(`Bot ${bot.id} is not active; refusing to change it.`);
      const token = decryptToken(bot.encrypted_token);
      const me = await telegram<{ id: number }>(token, "getMe");
      if (String(me.id) !== String(bot.telegram_bot_id)) {
        throw new Error(`Telegram identity mismatch for bot ${bot.id}; refusing to continue.`);
      }

      const info = await telegram<{ url?: string }>(token, "getWebhookInfo");
      if (info.url) {
        let current: URL;
        try { current = new URL(info.url); } catch { throw new Error(`Bot ${bot.id} has an invalid existing webhook URL.`); }
        if (!ALLOWED_CURRENT_HOSTS.has(current.hostname) || current.pathname !== "/api/telegram/webhook") {
          throw new Error(`Bot ${bot.id} points to an unrecognized webhook host/path; no webhook was changed.`);
        }
        const currentBotId = current.searchParams.get("botId");
        if (currentBotId && currentBotId !== bot.id) {
          throw new Error(`Bot ${bot.id} webhook has a mismatched botId; no webhook was changed.`);
        }
      }

      const webhookUrl = new URL("/api/telegram/webhook", APP_URL);
      webhookUrl.searchParams.set("botId", bot.id);
      prepared.push({ bot, token, webhookUrl: webhookUrl.toString() });
      console.log(`Preflight passed for bot ${bot.id}: Telegram identity verified; current webhook destination is safe to migrate.`);
    }

    console.log(`Mode: ${apply ? "APPLY" : "DRY RUN"}`);
    if (!apply) {
      console.log("No database writes or Telegram webhook changes were made. Review the output, then rerun with --apply.");
    } else {
      for (const item of prepared) {
        const newSecret = randomBytes(32).toString("hex");
        const newHash = sha256(newSecret);
        const client = await pool.connect();
        let updated = false;
        try {
          await client.query("BEGIN");
          const update = await client.query(
            "UPDATE bots SET webhook_secret_hash=$1 WHERE id=$2 RETURNING id",
            [newHash, item.bot.id],
          );
          if (update.rowCount !== 1) throw new Error(`Could not update webhook secret hash for bot ${item.bot.id}.`);
          await client.query("COMMIT");
          updated = true;

          await telegram(item.token, "setWebhook", {
            url: item.webhookUrl,
            secret_token: newSecret,
            allowed_updates: ["message", "edited_message", "callback_query"],
            drop_pending_updates: false,
          });
          console.log(`Success: Production webhook configured for bot ${item.bot.id}.`);
        } catch (error) {
          if (updated) {
            await client.query(
              "UPDATE bots SET webhook_secret_hash=$1 WHERE id=$2",
              [item.bot.webhook_secret_hash, item.bot.id],
            );
          }
          throw error;
        } finally {
          client.release();
        }
      }
      console.log("Success: both Production bot webhooks were configured. No token values were displayed.");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Webhook migration failed.");
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
