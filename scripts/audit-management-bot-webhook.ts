import "dotenv/config";

const TOKEN = process.env.MANAGEMENT_BOT_TOKEN?.trim();
const SECRET = process.env.MANAGEMENT_BOT_WEBHOOK_SECRET?.trim();
const TARGET = "https://telegram-bot-saas-app-ggr7-production.up.railway.app/api/telegram/management-webhook";
const APPLY = process.argv.includes("--apply");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!TOKEN) fail("Missing MANAGEMENT_BOT_TOKEN. Run through Railway CLI so Production variables are injected.");
if (!SECRET) fail("Missing MANAGEMENT_BOT_WEBHOOK_SECRET. Run through Railway CLI so Production variables are injected.");
if (!/^[A-Za-z0-9_-]{1,256}$/.test(SECRET)) fail("MANAGEMENT_BOT_WEBHOOK_SECRET has an invalid Telegram secret-token format.");

async function telegram<T>(method: string, body?: Record<string, unknown>): Promise<T> {
  const response = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null) as { ok?: boolean; result?: T } | null;
  if (!response.ok || !result?.ok) fail(`Telegram ${method} failed (HTTP ${response.status}); response details suppressed.`);
  return result.result as T;
}

type Me = { id: number; username?: string; is_bot: boolean };
type WebhookInfo = {
  url: string;
  pending_update_count?: number;
  last_error_date?: number;
  last_error_message?: string;
  has_custom_certificate?: boolean;
};

function safeDestination(raw: string): string {
  if (!raw) return "(not configured)";
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return "(configured; destination could not be parsed)";
  }
}

async function main() {
  const me = await telegram<Me>("getMe");
  if (!me.is_bot) fail("The configured Telegram identity is not a bot.");

  let info = await telegram<WebhookInfo>("getWebhookInfo");
  console.log("Management bot identity verified.");
  console.log(`Bot: ${me.username ? "@" + me.username : "(username hidden)"} (ID ${me.id})`);
  console.log(`Current webhook: ${safeDestination(info.url)}`);
  console.log(`Pending updates: ${info.pending_update_count ?? 0}`);
  if (info.last_error_date) {
    console.log(`Last Telegram delivery error: ${new Date(info.last_error_date * 1000).toISOString()}`);
    console.log("Telegram reported a previous delivery error; its text is intentionally suppressed.");
  }

  if (!APPLY) {
    console.log("Mode: DRY RUN. No Telegram webhook or database settings were changed.");
    console.log("If the destination is not the Production URL, rerun with --apply to reconnect it.");
    return;
  }

  if (info.url === TARGET) {
    console.log("Already connected to the expected Production webhook; no change needed.");
    return;
  }

  await telegram<boolean>("setWebhook", {
    url: TARGET,
    secret_token: SECRET,
    allowed_updates: ["message"],
    drop_pending_updates: false,
  });
  info = await telegram<WebhookInfo>("getWebhookInfo");
  if (info.url !== TARGET) fail("Webhook update returned, but verification did not match the Production endpoint.");
  console.log("Success: management bot webhook is now connected to Railway Production.");
  console.log(`Verified destination: ${safeDestination(info.url)}`);
  console.log(`Pending updates: ${info.pending_update_count ?? 0}`);
}

main().catch(() => fail("Management bot webhook audit failed; sensitive response details were suppressed."));
