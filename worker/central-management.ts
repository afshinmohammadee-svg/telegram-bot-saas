import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";
import { AsyncLocalStorage } from "node:async_hooks";
import { normalizeBookingText, normalizeIranMobile, bookingTimezone, localDateInZone, addIsoDays, bookingDuration, bookingDateLabel, bookingResourceGroupsForService, findAvailableBookingResources, availableBusinessSlots, bookingDeposit, depositInstructionsText, availableBookingDates, logBookingInsertFailure, bookingIdempotencyKey, isBookingIdempotencyConflict, checkBookingGuard, submitDepositReceipt, extractDepositReference, reservationSourceLabel, formatReservationLine, DEPOSIT_STATUS_LABELS, RESERVATION_STATUS_LABELS, findPhoneInPayload, logRubikaPayloadShape, rubikaChatDisplayName, compactKeypadRows, rubikaChatKeypad, rubikaKeypadSignature, rubikaKeypadDecision, rubikaKeypadCommitted, rubikaKnownKeypad, rubikaInlineOptions, rubikaButtonId, rubikaEditChatKeypadPayload, sendRubikaKeypadMessage, rubikaApiErrorLog, rubikaInlineKeypad, rubikaEventKey, rubikaEventSecond, RUBIKA_NUMERIC_KEYPAD, rubikaNumberedOptions, resolveRubikaNumericChoice } from "./bot-booking";

type Platform = "telegram" | "bale" | "rubika";
type Env = { APP_URL: string; PUBLIC_APP_URL?: string; CREDENTIALS_ENCRYPTION_KEY?: string; BOT_TOKEN_ENCRYPTION_KEY?: string; DEPLOY_ENV?: string };

const platforms: Platform[] = ["telegram", "bale", "rubika"];
// Non-critical work (keypad-signature persistence, manager notifications,
// last-seen stamps) runs after the reply via the fetch ctx.waitUntil the
// entrypoint registers here, instead of delaying the user's next step.
// Per-request scope (not a module global: concurrent webhooks overwrote
// each other's register, and the request pool was ended while deferred
// writes still needed it -> "pool error" after every Rubika step).
const deferredScope = new AsyncLocalStorage<{ register: (promise: Promise<unknown>) => void }>();
export function runWithDeferredWork<T>(register: (promise: Promise<unknown>) => void, fn: () => Promise<T>): Promise<T> {
  return deferredScope.run({ register }, fn);
}
// Rubika keypad signature for the current central-bot request, seeded
// from the already-loaded public_bot_sessions.metadata (no extra read):
// isolate memory alone lost it on cold isolates, so the same fixed
// numeric keypad was re-edited (flicker) on consecutive steps.
const centralKeypadScope = new AsyncLocalStorage<{ senderId: string; knownSig: string | null }>();
// Workers' AsyncLocalStorage has no enterWith (it throws at runtime), so
// handlePublicBotMessage opens the scope with run() around the whole
// request and seeding just mutates the store run() installed.
function seedCentralKeypadScope(senderId: string, knownSig: string | null) {
  const state = centralKeypadScope.getStore();
  if (state) { state.senderId = senderId; state.knownSig = knownSig; }
}
export function deferBotWork(promise: Promise<unknown>) {
  const safe = promise.catch(() => undefined);
  const scope = deferredScope.getStore();
  if (scope) scope.register(safe); else void safe;
}
const keyboard = [
  [{ text: "📦 سفارش‌های جدید" }, { text: "📅 نوبت‌های در انتظار" }],
  [{ text: "📊 گزارش امروز" }, { text: "ℹ️ راهنما" }],
];

function encryptionKey(env: Env): Buffer {
  const raw = env.BOT_TOKEN_ENCRYPTION_KEY || env.CREDENTIALS_ENCRYPTION_KEY;
  if (!raw) throw new Error("CREDENTIALS_ENCRYPTION_KEY is not configured");
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  const decoded = Buffer.from(raw, "base64");
  return decoded.length === 32 ? decoded : createHash("sha256").update(raw, "utf8").digest();
}
function encryptToken(token: string, env: Env): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(env), iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}
function decryptToken(payload: string, env: Env): string {
  const [version, iv, tag, data] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unsupported encrypted token format");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(env), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
function webhookSecret(platform: Platform, token: string, env: Env) {
  return createHmac("sha256", encryptionKey(env)).update("central-management-bot:" + platform + ":" + token).digest("base64url");
}
function safeEqualHex(a: string, b: string) {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
const SECURITY_HEADERS: Record<string,string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' https: wss:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};
function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...SECURITY_HEADERS } });
}
async function callBot(platform: Platform, token: string, method: string, payload: Record<string, unknown> = {}) {
  const url = platform === "telegram"
    ? `https://api.telegram.org/bot${token}/${method}`
    : platform === "bale"
      ? `https://tapi.bale.ai/bot${token}/${method}`
      : `https://botapi.rubika.ir/v3/${token}/${method}`;
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  const rawBody = await response.text();
  let data: Record<string, any> = {};
  try { data = JSON.parse(rawBody) as Record<string, any>; } catch { /* non-JSON body: status fields below stay empty */ }
  if (!response.ok || (platform === "rubika" && data.status !== "OK")) {
    // Carry HTTP + API status/detail for safe logging (rubikaApiErrorLog);
    // the old throw discarded the body, so editChatKeypad failures logged
    // no Rubika error at all.
    const error = new Error(platform === "rubika"
      ? String(data.status_det ?? data.status ?? `پاسخ سرویس ${platform} ناموفق بود (${response.status}).`)
      : `پاسخ سرویس ${platform} ناموفق بود (${response.status}).`) as Error & Record<string, unknown>;
    error.httpStatus = response.status;
    if (platform === "rubika") { error.rubikaStatus = data.status; error.rubikaStatusDet = data.status_det; }
    throw error;
  }
  if (platform === "rubika") {
    return data.data as Record<string, any>;
  }
  if (data.ok !== true) throw new Error(String(data.description ?? "توکن ربات معتبر نیست."));
  return data.result as Record<string, any>;
}
function botIdentity(platform: Platform, raw: Record<string, any>) {
  const value = platform === "rubika" && raw.bot && typeof raw.bot === "object" ? raw.bot : raw;
  return {
    id: String(value.id ?? value.bot_id ?? ""),
    username: typeof value.username === "string" ? value.username : null,
    firstName: typeof value.first_name === "string" ? value.first_name : typeof value.name === "string" ? value.name : typeof value.bot_title === "string" ? value.bot_title : null,
  };
}
function publicIntegration(row: Record<string, any>) {
  return {
    platform: row.platform,
    configured: true,
    bot: { id: row.bot_external_id ?? null, username: row.bot_username ?? null, firstName: row.bot_first_name ?? null },
    status: row.status,
    webhookConfigured: row.status === "active" && Boolean(row.webhook_url),
    webhookUrl: row.webhook_url ?? null,
    lastError: row.last_error ?? null,
    connectedAt: row.connected_at ?? null,
  };
}

async function requireSuperAdmin(request: Request, auth: any, pool: Pool): Promise<{ error: Response } | { userId: string }> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return { error: json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401) };
  const result = await pool.query('SELECT role FROM public."user" WHERE id=$1', [session.user.id]);
  if (result.rows[0]?.role !== "super_admin") return { error: json({ error: "دسترسی مدیر کل لازم است." }, 403) };
  return { userId: String(session.user.id) };
}

export async function managementBotsApi(request: Request, env: Env, pool: Pool, auth: any, setRequestContext?: (patch: {userId?: string; isSuperAdmin?: boolean}) => void): Promise<Response> {
  const access = await requireSuperAdmin(request, auth, pool);
  if ("error" in access) return access.error;
  setRequestContext?.({userId:access.userId,isSuperAdmin:true});
  if (request.method === "GET") {
    const result = await pool.query("SELECT platform,bot_external_id,bot_username,bot_first_name,status,webhook_url,last_error,connected_at FROM public.central_bot_integrations ORDER BY platform");
    const byPlatform = new Map<string, ReturnType<typeof publicIntegration>>(result.rows.map((row: any) => [String(row.platform), publicIntegration(row)] as const));
    return json({ integrations: platforms.map(platform => byPlatform.get(platform) ?? {
      platform, configured: false, bot: null, status: "not_configured", webhookConfigured: false, webhookUrl: null, lastError: null, connectedAt: null,
    }) });
  }
  if (request.method !== "POST") return json({ error: "روش درخواست پشتیبانی نمی‌شود." }, 405);
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return json({ error: "اطلاعات ارسالی معتبر نیست." }, 400); }
  const platform = String(body.platform ?? "") as Platform;
  const action = String(body.action ?? "connect");
  if (!platforms.includes(platform)) return json({ error: "سکوی پیام‌رسان معتبر نیست." }, 400);
  if (action === "connect") {
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!token || token.length > 500) return json({ error: "توکن ربات را وارد کن." }, 400);
    try {
      const identity = botIdentity(platform, await callBot(platform, token, "getMe"));
      if (!identity.id) return json({ error: "سرویس پیام‌رسان شناسه ربات را برنگرداند." }, 502);
      const secret = webhookSecret(platform, token, env);
      const saved = await pool.query(`INSERT INTO public.central_bot_integrations
        (platform,encrypted_token,bot_external_id,bot_username,bot_first_name,webhook_secret_hash,webhook_url,status,last_error,connected_at,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,NULL,'connected',NULL,now(),now())
        ON CONFLICT(platform) DO UPDATE SET encrypted_token=EXCLUDED.encrypted_token,bot_external_id=EXCLUDED.bot_external_id,
        bot_username=EXCLUDED.bot_username,bot_first_name=EXCLUDED.bot_first_name,webhook_secret_hash=EXCLUDED.webhook_secret_hash,
        webhook_url=NULL,status='connected',last_error=NULL,connected_at=now(),updated_at=now()
        RETURNING platform,bot_external_id,bot_username,bot_first_name,status,webhook_url,last_error,connected_at`,
        [platform, encryptToken(token, env), identity.id, identity.username, identity.firstName, sha256(secret)]);
      return json({ success: true, integration: publicIntegration(saved.rows[0]) });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "اعتبارسنجی توکن ناموفق بود." }, 502);
    }
  }
  if (action === "webhook") {
    const stored = await pool.query("SELECT encrypted_token FROM public.central_bot_integrations WHERE platform=$1", [platform]);
    if (!stored.rowCount) return json({ error: "ابتدا توکن این ربات را ذخیره و اعتبارسنجی کن." }, 404);
    try {
      const token = decryptToken(String(stored.rows[0].encrypted_token), env);
      const secret = webhookSecret(platform, token, env);
      const appUrl = new URL(env.APP_URL || "");
      if (appUrl.protocol !== "https:" || appUrl.hostname !== "telegram-bot-saas-cloudflare-preview.afshin-mohammadee.workers.dev") {
        return json({ error: "نشانی امن Worker پیش‌نمایش تنظیم نشده است." }, 403);
      }
      const webhookUrl = new URL(platform === "telegram" ? "/api/telegram/management-webhook" : `/api/management/webhook/${platform}/${secret}`, appUrl).toString();
      if (platform === "rubika") {
        // Inline button answers (incl. AskMyPhoneNumber) arrive only via
        // ReceiveInlineMessage; ReceiveUpdate alone never delivers them.
        for (const type of ["ReceiveUpdate", "ReceiveInlineMessage"]) await callBot(platform, token, "updateBotEndpoints", { url: webhookUrl, type });
      } else {
        await callBot(platform, token, "setWebhook", {
          url: webhookUrl,
          ...(platform === "telegram" ? { secret_token: secret, allowed_updates: ["message"] } : {}),
          drop_pending_updates: false,
        });
      }
      const saved = await pool.query("UPDATE public.central_bot_integrations SET webhook_url=$2,status='active',last_error=NULL,updated_at=now() WHERE platform=$1 RETURNING platform,bot_external_id,bot_username,bot_first_name,status,webhook_url,last_error,connected_at", [platform, webhookUrl]);
      return json({ success: true, integration: publicIntegration(saved.rows[0]) });
    } catch (error) {
      const message = error instanceof Error ? error.message : "ثبت وبهوک ناموفق بود.";
      await pool.query("UPDATE public.central_bot_integrations SET status='error',last_error=$2,updated_at=now() WHERE platform=$1", [platform, message.slice(0, 500)]).catch(() => undefined);
      return json({ error: message }, 502);
    }
  }
  return json({ error: "عملیات درخواستی معتبر نیست." }, 400);
}

export async function managementLinkChallengeApi(request: Request, env: Env, pool: Pool, auth: any, setRequestContext?: (patch: {userId?: string}) => void): Promise<Response> {
  if (request.method !== "POST") return json({ error: "روش درخواست پشتیبانی نمی‌شود." }, 405);
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return json({ error: "برای ساخت کد اتصال ابتدا وارد حساب شو." }, 401);
  setRequestContext?.({userId:String(session.user.id)});
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return json({ error: "اطلاعات ارسالی معتبر نیست." }, 400); }
  const platform = String(body.platform ?? "") as Platform;
  if (!platforms.includes(platform)) return json({ error: "سکوی پیام‌رسان معتبر نیست." }, 400);
  const integration = await pool.query("SELECT bot_username,status FROM public.app_public_management_bot_info($1)", [platform]);
  if (!integration.rowCount) return json({ error: "ربات مرکزی این پیام‌رسان هنوز راه‌اندازی نشده است." }, 503);
  const recent = await pool.query("SELECT count(*)::int AS total FROM public.telegram_link_challenges WHERE user_id=$1 AND created_at>now()-interval '10 minutes'", [session.user.id]);
  if (Number(recent.rows[0]?.total ?? 0) >= 5) return json({ error: "تعداد درخواست کد اتصال زیاد است؛ چند دقیقه دیگر دوباره تلاش کن." }, 429);
  const token = randomBytes(24).toString("base64url");
  await pool.query("INSERT INTO public.telegram_link_challenges(user_id,platform,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '10 minutes')", [session.user.id, platform, sha256(token)]);
  const username = typeof integration.rows[0].bot_username === "string" ? integration.rows[0].bot_username.replace(/^@/, "") : "";
  const url = platform === "telegram" && /^[A-Za-z0-9_]{5,32}$/.test(username)
    ? `https://t.me/${username}?start=${token}`
    : platform === "bale" && /^[A-Za-z0-9_]{3,64}$/.test(username)
      ? `https://ble.ir/${username}`
      : platform === "rubika" && /^[A-Za-z0-9_]{3,64}$/.test(username)
        ? `https://rubika.ir/${username}`
        : null;
  const instructions = platform === "telegram" && url
    ? "لینک را با همان حسابی باز کن که می‌خواهی به پنل کسب‌وکار متصل شود و Start را بزن."
    : platform === "bale" && url
      ? "ربات را در بله باز کن و دستور اتصال یک‌بارمصرف را در گفتگوی خصوصی آن بفرست."
      : platform === "rubika" && url
        ? "ربات را در روبیکا باز کن و دستور اتصال یک‌بارمصرف را در گفتگوی خصوصی آن بفرست."
        : "ربات مرکزی را در پیام‌رسان باز کن و دستور اتصال نمایش‌داده‌شده را در گفتگوی خصوصی آن بفرست.";
  return json({ platform, botUsername: username || null, token, command: `/link ${token}`, url, expiresInSeconds: 600, instructions }, 201);
}


export async function managementLinkStatusApi(request: Request, pool: Pool, auth: any, setRequestContext?: (patch: {userId?: string}) => void): Promise<Response> {
  if (request.method !== "GET") return json({ error: "روش درخواست پشتیبانی نمی‌شود." }, 405);
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return json({ error: "برای مشاهده وضعیت اتصال ابتدا وارد حساب شو." }, 401);
  const userId = String(session.user.id);
  setRequestContext?.({ userId });
  const result = await pool.query(
    "SELECT platform,username,display_name,linked_at,last_seen_at FROM public.management_channel_accounts WHERE user_id=$1 ORDER BY platform",
    [userId]
  );
  const botInfo = await pool.query("SELECT p.platform,info.bot_username,info.status FROM (VALUES ('telegram'),('bale'),('rubika')) AS p(platform) CROSS JOIN LATERAL public.app_public_management_bot_info(p.platform) AS info WHERE info.status='active' ORDER BY p.platform");
  const workspaces = await pool.query(`SELECT w.id,w.name,w.slug,w.created_at
    FROM public.workspaces w LEFT JOIN public.workspace_members m ON m.workspace_id=w.id AND m.user_id=$1
    WHERE w.owner_user_id=$1 OR (m.user_id=$1 AND m.role IN ('owner','admin','manager'))
    GROUP BY w.id,w.name,w.slug,w.created_at
    ORDER BY w.name,w.created_at`, [userId]);
  const publicBotLinks = workspaces.rows.flatMap((workspace:any) => botInfo.rows.flatMap((bot:any) => {
    const platform = String(bot.platform) as Platform;
    const username = String(bot.bot_username || "").replace(/^@/, "");
    const valid = platform === "telegram" ? /^[A-Za-z0-9_]{5,32}$/.test(username) : /^[A-Za-z0-9_]{3,64}$/.test(username);
    if (!valid || !platforms.includes(platform)) return [];
    const slug = String(workspace.slug);
    const command = platform === "telegram" ? `/start biz_${slug}` : `شروع biz_${slug}`;
    const url = platform === "telegram" ? `https://t.me/${username}?start=biz_${encodeURIComponent(slug)}`
      : platform === "bale" ? `https://ble.ir/${username}?start=biz_${encodeURIComponent(slug)}` : `https://rubika.ir/${username}`;
    return [{ workspaceId:String(workspace.id),workspaceName:String(workspace.name),platform,platformLabel:platform==="telegram"?"تلگرام":platform==="bale"?"بله":"روبیکا",username,url,command,requiresCommand:platform==="rubika" }];
  }));
  return json({ accounts: result.rows.map(row => ({
    platform: String(row.platform),
    username: typeof row.username === "string" ? row.username : null,
    displayName: typeof row.display_name === "string" ? row.display_name : null,
    linkedAt: row.linked_at ?? null,
    lastSeenAt: row.last_seen_at ?? null,
  })), publicBot: { links: publicBotLinks } });
}

function normalizeUpdate(platform: Platform, body: Record<string, any>) {
  const update = body.update && typeof body.update === "object" ? body.update : body;
  const inlineMessage = platform === "rubika" ? (update.inline_message ?? body.inline_message) : null;
  const message = platform === "rubika" ? (inlineMessage ?? update.new_message ?? update.message) : (update.message ?? update.edited_message ?? update.new_message);
  const from = message?.from ?? message?.sender ?? {};
  const chat = message?.chat ?? {};
  const senderId = String(from.id ?? message?.sender_id ?? inlineMessage?.sender_id ?? update.sender_id ?? "");
  const chatId = String(chat.id ?? message?.chat_id ?? inlineMessage?.chat_id ?? update.chat_id ?? "");
  const auxButtonId = String(message?.aux_data?.button_id ?? inlineMessage?.aux_data?.button_id ?? update.aux_data?.button_id ?? "");
  const auxCommand = /^mgmt_confirm_([0-9a-f-]{36})$/i.test(auxButtonId) ? "تایید نوبت "+auxButtonId.slice(13)
    : /^mgmt_cancel_([0-9a-f-]{36})$/i.test(auxButtonId) ? "لغو نوبت "+auxButtonId.slice(12)
    : auxButtonId==="mgmt_pending" ? "📅 نوبت‌های در انتظار" : "";
  const text = auxCommand || String(message?.text ?? inlineMessage?.text ?? update.text ?? "").trim();
  const baseUpdateKey = String(update.update_id ?? message?.message_id ?? message?.id ?? update.message_id ?? `${chatId}:${message?.time ?? Date.now()}`);
  const isPrivate = chat.type === undefined || chat.type === "private";
  const rawContact = message?.contact ?? message?.contact_message ?? update.contact_message ?? update.contact ?? null;
  const foundPhone = platform === "rubika" ? findPhoneInPayload(body) : null;
  if (platform === "rubika") logRubikaPayloadShape("central", body, {endpoint: inlineMessage?"ReceiveInlineMessage":"ReceiveUpdate", auxButton: Boolean(auxButtonId), hasContact: Boolean(rawContact || foundPhone), phonePath: foundPhone?.path || null});
  const contactOwnerId = rawContact?.user_id ?? rawContact?.user?.id ?? rawContact?.user?.user_id ?? foundPhone?.ownerId;
  const contactPrivate = platform === "rubika" ? (/^u0/i.test(chatId) || chat.type === undefined || chat.type === "private" || String(chat.chat_type||"").toLowerCase()==="user") : (chat.type === undefined || chat.type === "private" || chatId === senderId);
  const contactOwnerMatches = platform === "rubika" && (rawContact || foundPhone) ? (contactOwnerId === undefined || String(contactOwnerId) === senderId) : (contactOwnerId !== undefined && String(contactOwnerId) === senderId);
  const contactPhone = (rawContact || foundPhone) && contactPrivate && contactOwnerMatches ? normalizeIranMobile(String(rawContact?.phone_number ?? rawContact?.phone ?? foundPhone?.phone ?? "")) : "";
  const contact = (rawContact || foundPhone) ? { phone: contactPhone, invalid: !contactPrivate || !contactOwnerMatches || !contactPhone } : null;
  const rawPhoto=Array.isArray(message?.photo)?message.photo[message.photo.length-1]:(message?.photo||message?.document||message?.file||null);
  const attachment=rawPhoto&&(rawPhoto.file_id||rawPhoto.fileId||rawPhoto.id)?{fileId:String(rawPhoto.file_id||rawPhoto.fileId||rawPhoto.id),messageId:String(message?.message_id??message?.id??""),caption:String(message?.caption||"").trim()}:null;
  const username = typeof from.username === "string" ? from.username : null;
  const displayName = [from.first_name ?? from.firstName ?? foundPhone?.firstName, from.last_name ?? from.lastName ?? foundPhone?.lastName].filter(Boolean).join(" ") || (typeof from.name==="string"?from.name:"") || username;
  const eventSecond = platform === "rubika" ? rubikaEventSecond(update.update_time, message?.time, inlineMessage?.time, body.update_time) : "";
  const updateKey = platform === "rubika"
    ? rubikaEventKey({chatId, senderId, buttonId: auxButtonId, contactHash: contact ? sha256(contact.phone||"invalid").slice(0,16) : "", eventSecond, fallback: contact ? baseUpdateKey+":contact:"+sha256(contact.phone||"invalid").slice(0,16) : baseUpdateKey})
    : contact ? baseUpdateKey+":contact:"+sha256(contact.phone||"invalid").slice(0,16) : baseUpdateKey;
  return { senderId, chatId, attachment, text: contact ? "__platform_contact_shared__" : text, updateKey, isPrivate, username, displayName, contact };
}
async function sendMessage(pool: Pool|null, platform: Platform, token: string, chatId: string, text: string, customKeyboard: {text:string;request_contact?:boolean}[][] = keyboard, requestContact = false, inlineLink?: {label:string;url:string}, keepKeypad = false, opts?: { keypadSigPersisted?: boolean }) {
  const sendStartedAt = Date.now();
  const payload: Record<string, unknown> = { chat_id: chatId, text };
  let signature = "";
  let appliedSignature = "";
  let rubikaKeypadChanged = false;
  let rubikaChatKeyboard: {text:string;request_contact?:boolean}[][] = customKeyboard;
  if (platform === "rubika") {
    // Step options tried inline_keypad to avoid chat-keypad rebuild
    // flicker, but Rubika renders inline Simple buttons as plain floating
    // text with no button background (verified on device 2027-01-01;
    // format id/type/button_text matches the documented Keypad model).
    // Broken look is worse than flicker: step menus are back on
    // chat_keypad, which renders real buttons. No inline_keypad is
    // mixed into step messages at all; links go in the text.
    signature = rubikaKeypadSignature(customKeyboard);
    const labels = customKeyboard.flatMap(row => row.map(b => b.text));
    const isRootMenu = (labels.includes("📅 رزرو وقت") && labels.includes("🛍️ محصولات و خدمات"))
      || (labels.includes("🏢 فضاهای کاری") && labels.includes("ℹ️ راهنما") && !labels.some(l => /^(تایید|تأیید|لغو) نوبت /.test(l)))
      || signature === rubikaKeypadSignature(keyboard);
    // Known signature from the session metadata already loaded for this
    // request (centralKeypadScope); isolate memory is only a fallback for
    // sends outside a public session (management/notifications). Reading
    // it costs no extra query, so a cold isolate omits the edit when the
    // keypad on screen is already this one.
    const known = centralKeypadScope.getStore()?.knownSig ?? rubikaKnownKeypad("central", chatId);
    let decision: "New"|null = null;
    if (keepKeypad) {
      // Notification: never touch the current keypad.
    } else if (known !== signature) {
      decision = "New";
      rubikaKeypadChanged = true;
      appliedSignature = signature;
    }
    console.log("Rubika keypad decision", JSON.stringify({scope:"central", decision: decision ? "edit" : "omit", keepKeypad, sig: sha256(signature).slice(0,12), prepMs: Date.now()-sendStartedAt}));
    if (inlineLink) {
      // No inline_keypad alongside the reply/chat keypad (mixed keyboards
      // render as floating text over the bottom menu on Rubika): the link
      // goes in the message text instead.
      payload.text = text + "\n\n" + inlineLink.label + ":\n" + inlineLink.url;
    }
  } else {
    payload.reply_markup = inlineLink
      ? { inline_keyboard: [[{ text: inlineLink.label, url: inlineLink.url }]] }
      : { keyboard: customKeyboard, resize_keyboard: true, is_persistent: true };
  }
  try {
    if (platform === "rubika" && rubikaKeypadChanged) {
      // editChatKeypad swaps the menu in place (no hide/show flicker);
      // sendMessage+"New" only as fallback if the edit API fails.
      const sentVia = await sendRubikaKeypadMessage({
        keypadChanged: true,
        editKeypad: () => callBot(platform, token, "editChatKeypad", rubikaEditChatKeypadPayload(chatId, rubikaChatKeyboard)),
        sendPlain: () => callBot(platform, token, "sendMessage", payload),
        sendWithNewKeypad: () => callBot(platform, token, "sendMessage", { ...payload, chat_keypad_type: "New", chat_keypad: rubikaChatKeypad(rubikaChatKeyboard) }),
      });
      if (sentVia.keypadVia === "new-fallback") console.warn("Rubika editChatKeypad failed, used sendMessage New fallback", JSON.stringify({ scope: "central", ...rubikaApiErrorLog(sentVia.editError) }));
    } else {
      await callBot(platform, token, "sendMessage", payload);
    }
    if (platform === "rubika" && appliedSignature) {
      rubikaKeypadCommitted("central", chatId, appliedSignature);
      const keypadState = centralKeypadScope.getStore();
      if (keypadState) keypadState.knownSig = appliedSignature;
      // Persist deferred (off the reply path) into the session metadata
      // the next request already loads. Numeric steps piggyback the sig
      // on their rubikaNumeric write instead (keypadSigPersisted).
      if (pool && !opts?.keypadSigPersisted) {
        deferBotWork(pool.query("UPDATE public.public_bot_sessions SET metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{rubikaKeypadSig}',$4::jsonb,true) WHERE platform=$1 AND (external_user_id=$2 OR external_chat_id=$3)", [platform, keypadState?.senderId || "", chatId, JSON.stringify(appliedSignature)]));
      }
    }
  } catch (error) {
    // Exactly one retry, plain text with chat_keypad_type omitted.
    // (The old path re-sent the identical payload, then a bare message:
    // up to 3 sends per reply, keypad rebuilt then dropped = flicker, and a
    // delivered-but-errored first send duplicated the message.)
    console.error("Public bot sendMessage failed, retrying once plain", platform, error instanceof Error ? error.message : String(error));
    const retry: Record<string, unknown> = { chat_id: chatId, text: inlineLink ? text+"\n"+inlineLink.url : text };
    await callBot(platform, token, "sendMessage", retry);
  }
}

// Main menu never carries the phone button: it appears only at the
// booking/order phone step (optionKeyboard requestContact).
function publicBotKeyboard(showManagementSwitch=false,_verifiedPhone=""): {text:string;request_contact?:boolean}[][] {
  const rows:{text:string;request_contact?:boolean}[][]=[
    [{text:"📅 رزرو وقت"},{text:"📋 رزروهای من"}],
    [{text:"🛍️ محصولات و خدمات"}],
    [{text:"🕒 ساعات کاری"},{text:"☎️ تماس با ما"}],
    [{text:"🌐 باز کردن صفحه کسب‌وکار"},{text:"🏠 منوی اصلی"}],
  ];
  if(showManagementSwitch)rows.push([{text:"🔐 ورود به مدیریت کسب‌وکار"}]);
  return rows;
}
function publicStorefrontUrl(env:Env,slug:string) {
  // Public/customer links must use the branded storefront domain, not the internal Worker/auth origin.
  const base=String(env.PUBLIC_APP_URL||"").trim();
  if(!base)return "";
  try {
    const parsed=new URL(base);
    if(parsed.protocol!=="https:" || parsed.username || parsed.password) return "";
    return new URL("/s/"+encodeURIComponent(slug),parsed.origin).toString();
  } catch { return ""; }
}
function publicCatalogItemId(item:any) {
  const existing=String(item?.id||"").trim();
  if(existing)return existing;
  const name=String(item?.name||"").trim();
  return name?"legacy-"+Array.from(name).map(character=>character.codePointAt(0)!.toString(16)).join("").slice(0,32):"";
}
function publicStorefrontItemUrl(env:Env,slug:string,itemId:string) {
  const base=publicStorefrontUrl(env,slug);
  if(!base || !itemId)return base;
  try {
    const url=new URL(base);
    url.searchParams.set("item",itemId);
    return url.toString();
  } catch { return base; }
}
function optionKeyboard(options:string[],requestContact=false):{text:string;request_contact?:boolean}[][]{
  // Compact rows (بله/خیر/منوی اصلی in ONE row): 1-2 row keypads render as
  // giant buttons filling half the Rubika screen.
  const rows:{text:string;request_contact?:boolean}[][]=compactKeypadRows(options).map(row=>row.map(text=>({text})));
  if(requestContact)rows.push([{text:"📱 ارسال شماره موبایل",request_contact:true}]);
  return rows;
}
async function loadPublicSessionState(pool:Pool,platform:Platform,senderId:string){
  try{
    const r=await pool.query("SELECT metadata,verified_phone FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,senderId]);
    return {flow:r.rows[0]?.metadata?.bookingFlow||null,verifiedPhone:normalizeIranMobile(String(r.rows[0]?.verified_phone||""))};
  }catch{return {flow:null,verifiedPhone:""};}
}
async function savePublicBookingFlow(pool:Pool,platform:Platform,senderId:string,flow:any|null){
  try{
    if(flow)await pool.query("UPDATE public.public_bot_sessions SET metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{bookingFlow}',$3::jsonb,true) WHERE platform=$1 AND external_user_id=$2",[platform,senderId,JSON.stringify(flow)]);
    else await pool.query("UPDATE public.public_bot_sessions SET metadata=COALESCE(metadata,'{}'::jsonb)-'bookingFlow' WHERE platform=$1 AND external_user_id=$2",[platform,senderId]);
  }catch(error){console.error("Public booking flow save failed (migration 0047 applied?)",error);}
}
async function storePublicVerifiedPhone(pool:Pool,platform:Platform,senderId:string,phone:string){
  try{
    const r=await pool.query("UPDATE public.public_bot_sessions SET verified_phone=$3,phone_verified_at=now() WHERE platform=$1 AND external_user_id=$2",[platform,senderId,phone]);
    if(!r.rowCount)console.error("Public verified phone save matched no session row",platform,senderId);
    return Boolean(r.rowCount);
  }catch(error){console.error("Public verified phone save failed (migration 0047 applied?)",error);return false;}
}
async function storePublicManualPhone(pool:Pool,platform:Platform,senderId:string,phone:string){
  try{const r=await pool.query("UPDATE public.public_bot_sessions SET metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{manualPhone}',$3::jsonb,true) WHERE platform=$1 AND external_user_id=$2",[platform,senderId,JSON.stringify(phone)]);return Boolean(r.rowCount);}catch(error){console.error("Public manual phone save failed",error);return false;}
}
async function handlePublicBotMessageInner(
  pool:Pool,platform:Platform,token:string,update:{senderId:string;chatId:string;text:string;username:string|null;displayName:string|null;contact?:{phone:string;invalid:boolean}|null;attachment?:{fileId:string;messageId:string;caption:string}|null},
  env:Env,slugHint?:string,setContext?:(patch:{publicSlug?:string})=>void
) {
  const normalized=normalizeText(update.text);
  let slug=String(slugHint||"");
  if(!slug){
    const session=await pool.query("SELECT workspace_slug,metadata FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,update.senderId]);
    slug=String(session.rows[0]?.workspace_slug||"");
    seedCentralKeypadScope(update.senderId,session.rows[0]?.metadata?.rubikaKeypadSig||null);
  }
  if(!slug){
    await sendMessage(pool,platform,token,update.chatId,"سلام! برای ورود به صفحه یک کسب‌وکار، لینک اختصاصی همان کسب‌وکار را باز کن. اگر لینک را نداری، از صاحب کسب‌وکار بخواه لینک ربات عمومی‌اش را برایت بفرستد.",[[{text:"ℹ️ راهنما"}]]);
    return true;
  }
  setContext?.({publicSlug:slug});
  // One logical query for workspace + session upsert (was two = 8 DB
  // statements with BEGIN/set_config/COMMIT wrapping each).
  const runSessionQuery=()=>pool.query(`WITH ws AS (
      SELECT w.id,w.name,w.slug,b.config,b.template_key
      FROM public.workspaces w JOIN public.bots b ON b.workspace_id=w.id
      WHERE w.slug=$1 AND w.status='active' ORDER BY b.updated_at DESC LIMIT 1
    ), sess AS (
      INSERT INTO public.public_bot_sessions(platform,external_user_id,external_chat_id,workspace_id,workspace_slug,display_name,username,last_seen_at,bot_mode)
      SELECT $2,$3,$4,ws.id,ws.slug,$5,$6,now(),'public' FROM ws
      ON CONFLICT(platform,external_user_id) DO UPDATE SET external_chat_id=EXCLUDED.external_chat_id,
        workspace_id=EXCLUDED.workspace_id,workspace_slug=EXCLUDED.workspace_slug,display_name=EXCLUDED.display_name,
        username=EXCLUDED.username,bot_mode='public',last_seen_at=now()
      RETURNING metadata,verified_phone
    )
    SELECT ws.id,ws.name,ws.slug,ws.config,ws.template_key,sess.metadata,sess.verified_phone FROM ws CROSS JOIN sess`,
    [slug,platform,update.senderId,update.chatId,update.displayName,update.username]);
  const result=await runSessionQuery().catch(async(error)=>{console.warn("Public session query retry",JSON.stringify({platform,cause:error instanceof Error?error.message:String(error),code:String((error as any)?.code||"")}));return runSessionQuery();});
  if(!result.rowCount){
    await sendMessage(pool,platform,token,update.chatId,"این صفحه کسب‌وکار در دسترس نیست یا هنوز فعال نشده است.");
    return true;
  }
  const workspace=result.rows[0],workspaceId=String(workspace.id),workspaceSlug=String(workspace.slug);
  seedCentralKeypadScope(update.senderId,result.rows[0]?.metadata?.rubikaKeypadSig||null);
  const sessionRow=result;
  const config=workspace.config&&typeof workspace.config==="object"?workspace.config:{};
  const data=config.businessData&&typeof config.businessData==="object"?config.businessData:{};
  const info=data.businessInfo&&typeof data.businessInfo==="object"?data.businessInfo:{};
  const businessName=String(info.name||workspace.name||"کسب‌وکار");
  const storefront=publicStorefrontUrl(env,workspaceSlug);
  const items=Array.isArray(data.catalogItems)?data.catalogItems.filter((item:any)=>item&&item.name&&item.available!==false):[];
  const products=items.filter((item:any)=>item.type!=="service");
  const services=items.filter((item:any)=>item.type==="service");
  const hours=Array.isArray(data.hours)?data.hours.filter((item:any)=>item.enabled===true):[];
  const state={flow:sessionRow.rows[0]?.metadata?.bookingFlow||null,verifiedPhone:normalizeIranMobile(String(sessionRow.rows[0]?.verified_phone||""))};
  let flow=state.flow;const verifiedPhone=state.verifiedPhone;
  let normalizedText=normalizeBookingText(update.text);
  let bookingStart=/رزرو|نوبت|وقت ملاقات|وقت بگیر/.test(normalizedText)&&!/رزروهای من/.test(normalizedText);
  const sendFlow=async(answer:string,options:string[],requestContact=false,linkUrl="",page=0)=>{
    // Rubika booking steps: fixed numeric keypad, options numbered in
    // text (keypad never changes between steps = no flicker). Phone step
    // is the exception: AskMyPhoneNumber must be on the chat keypad.
    if(platform==="rubika"&&!requestContact){
      const numeric=rubikaNumberedOptions(answer,options,page);
      await sendMessage(pool,platform,token,update.chatId,numeric.text,RUBIKA_NUMERIC_KEYPAD,false,linkUrl?{label:"💳 پرداخت بیعانه",url:linkUrl}:undefined,false,{keypadSigPersisted:true});
      // One deferred write after a successful send: numeric mapping +
      // keypad signature together (no extra query), so the next step on
      // any isolate compares against the persisted sig and omits edit.
      deferBotWork(pool.query("UPDATE public.public_bot_sessions SET metadata=jsonb_set(jsonb_set(COALESCE(metadata,'{}'::jsonb),'{rubikaNumeric}',$3::jsonb,true),'{rubikaKeypadSig}',$4::jsonb,true) WHERE platform=$1 AND external_user_id=$2",[platform,update.senderId,JSON.stringify({answer,options:numeric.options,page:numeric.page}),JSON.stringify(rubikaKeypadSignature(RUBIKA_NUMERIC_KEYPAD))]));
      return true;
    }
    await sendMessage(pool,platform,token,update.chatId,answer,optionKeyboard(options,requestContact),requestContact,platform==="rubika"&&linkUrl?{label:"💳 پرداخت بیعانه",url:linkUrl}:undefined);
    if(linkUrl&&platform!=="rubika"){try{await callBot(platform,token,"sendMessage",{chat_id:update.chatId,text:"💳 پرداخت بیعانه",reply_markup:{inline_keyboard:[[{text:"💳 پرداخت بیعانه",url:linkUrl}]]}})}catch(error){console.error("Deposit gateway button failed",error)}}
    return true;
  };
  // Map a Rubika digit tap back to the numbered option of the last step.
  if(platform==="rubika"&&!update.contact){
    const storedNumeric=sessionRow.rows[0]?.metadata?.rubikaNumeric;
    const choice=resolveRubikaNumericChoice(update.text,storedNumeric);
    if(choice&&"nextPage" in choice)return sendFlow(String(storedNumeric.answer||""),storedNumeric.options,false,"",choice.nextPage);
    if(choice&&"label" in choice){update.text=choice.label;normalizedText=normalizeBookingText(update.text);bookingStart=/رزرو|نوبت|وقت ملاقات|وقت بگیر/.test(normalizedText)&&!/رزروهای من/.test(normalizedText);}
    if(/^(منوی اصلی|🏠 منوی اصلی|خانه|شروع|\/start)$/.test(normalizedText))deferBotWork(pool.query("UPDATE public.public_bot_sessions SET metadata=COALESCE(metadata,'{}'::jsonb)-'rubikaNumeric' WHERE platform=$1 AND external_user_id=$2",[platform,update.senderId]));
  }
  if(update.contact&&!flow){
    if(update.contact.invalid||!update.contact.phone)return sendFlow("شماره ارسالی قابل تأیید نیست؛ دکمه «📱 ارسال شماره موبایل» را با حساب خودت در گفت‌وگوی خصوصی بزن.",["🏠 منوی اصلی"],true);
    await storePublicVerifiedPhone(pool,platform,update.senderId,update.contact.phone);
    await sendMessage(pool,platform,token,update.chatId,"شماره موبایلت تأیید و ثبت شد ✅ حالا برای رزرو دیگر لازم نیست دوباره شماره بفرستی.",publicBotKeyboard(false,update.contact.phone));
    return true;
  }
  if(update.contact&&flow&&flow.stage!=="phone"){
    if(update.contact.invalid||!update.contact.phone)return sendFlow("شماره ارسالی قابل تأیید نیست؛ دکمه «📱 ارسال شماره موبایل» را با حساب خودت در گفت‌وگوی خصوصی بزن.",["🏠 منوی اصلی"],true);
    await storePublicVerifiedPhone(pool,platform,update.senderId,update.contact.phone);
    const stageOptions=flow.stage==="confirm"?["بله","خیر","🏠 منوی اصلی"]:flow.stage==="service"?(flow.options||[]).map((x:any)=>x.label):flow.stage==="resource"?(flow.resourceOptions||[]).map((x:any)=>x.name):flow.stage==="date"?(flow.dates||[]).map((x:any)=>x.label):flow.stage==="slot"?(flow.slots||[]).map((x:any)=>x.label):flow.stage==="name"?(update.displayName?["همین نام: "+update.displayName,"🏠 منوی اصلی"]:["🏠 منوی اصلی"]):flow.stage==="deposit_ref"?["بعداً","📋 رزروهای من","🏠 منوی اصلی"]:["📅 رزرو وقت","🏠 منوی اصلی"];
    const nextStep=flow.stage==="confirm"?"برای ثبت رزرو «بله» و برای لغو «خیر» را بفرست.":flow.stage==="name"?"حالا نام و نام خانوادگی‌ات را بفرست.":flow.stage==="deposit_ref"?"کد پیگیری بیعانه را بفرست یا «بعداً» را بزن.":"ادامه رزرو را از گزینه‌های زیر انجام بده.";
    return sendFlow("شماره موبایل دریافت و تأیید شد ✅\n"+nextStep,stageOptions.length?stageOptions:["🏠 منوی اصلی"]);
  }
  if(flow&&flow.stage==="deposit_ref"&&/رزروهای من|رزروهایم|نوبت من|پیگیری رزرو/.test(normalizedText)){await savePublicBookingFlow(pool,platform,update.senderId,null);flow=null;}
  if(flow||bookingStart){
    if(!data.booking?.enabled){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("امکان رزرو آنلاین در حال حاضر فعال نیست. برای هماهنگی با مجموعه تماس بگیر.",["☎️ تماس با ما","🏠 منوی اصلی"]);}
    if(!services.length){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("هنوز خدمتی برای رزرو ثبت نشده است.",["🏠 منوی اصلی"]);}
    if(/^(منوی اصلی|🏠 منوی اصلی|خانه|شروع|\/start)$/.test(normalizedText)){await savePublicBookingFlow(pool,platform,update.senderId,null);}
    else if(flow&&/^(بازگشت|برگشت|قبلی|↩️ بازگشت)$/.test(normalizedText)){
      flow={stage:"service",options:services.slice(0,10).map((x:any)=>({label:String(x.name).slice(0,40),id:String(x.id||x.name)}))};
      await savePublicBookingFlow(pool,platform,update.senderId,flow);
      return sendFlow("خدمت موردنظرت را انتخاب کن:",[...flow.options.map((x:any)=>x.label),"🏠 منوی اصلی"]);
    }
    else if(!flow){
      flow={stage:"service",options:services.slice(0,10).map((x:any)=>({label:String(x.name).slice(0,40),id:String(x.id||x.name)}))};
      await savePublicBookingFlow(pool,platform,update.senderId,flow);
      return sendFlow("حتماً، برای رزرو وقت ابتدا خدمت موردنظرت را انتخاب کن:",[...flow.options.map((x:any)=>x.label),"🏠 منوی اصلی"]);
    }
    else if(flow.stage==="service"){
      const selected=services.find((x:any)=>normalizeBookingText(String(x.name))===normalizedText||flow.options?.some((o:any)=>o.id===String(x.id||x.name)&&normalizeBookingText(o.label)===normalizedText));
      if(!selected)return sendFlow("یکی از خدمات زیر را انتخاب کن:",(flow.options||[]).map((x:any)=>x.label));
      const groups=bookingResourceGroupsForService(data,selected);
      const resources=Array.from(new Map((groups[0]||[]).map((r:any)=>[String(r.id),r])).values());
      const dates=resources.length>1?[]:await availableBookingDates(pool,workspaceId,data,selected,true);
      flow={stage:resources.length>1?"resource":"date",serviceId:String(selected.id||selected.name),serviceName:selected.name,service:selected,resourceOptions:resources.map((r:any)=>({id:String(r.id),name:String(r.name)})),dates};
      if(resources.length>1){await savePublicBookingFlow(pool,platform,update.senderId,flow);return sendFlow("برای «"+selected.name+"» کدام گزینه را ترجیح می‌دهی؟",[...resources.slice(0,10).map((r:any)=>String(r.name)),"↩️ بازگشت","🏠 منوی اصلی"]);}
      if(!dates.length){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("در ۱۴ روز آینده برای «"+selected.name+"» زمان آزادی نیست. برای هماهنگی با مجموعه تماس بگیر.",["☎️ تماس با ما","🏠 منوی اصلی"]);}
      await savePublicBookingFlow(pool,platform,update.senderId,flow);
      return sendFlow("برای «"+selected.name+"» کدام روز را می‌خواهی؟ (فقط روزهای دارای نوبت آزاد)",[...dates.map(d=>d.label),"↩️ بازگشت","🏠 منوی اصلی"]);
    }
    else if(flow.stage==="resource"){
      const chosen=(flow.resourceOptions||[]).find((r:any)=>normalizeBookingText(r.name)===normalizedText);
      if(!chosen)return sendFlow("یکی از گزینه‌ها را انتخاب کن:",(flow.resourceOptions||[]).map((r:any)=>r.name));
      const dates=await availableBookingDates(pool,workspaceId,data,flow.service,true,chosen.id);
      if(!dates.length){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("در ۱۴ روز آینده برای این گزینه زمان آزادی نیست. برای هماهنگی با مجموعه تماس بگیر.",["☎️ تماس با ما","🏠 منوی اصلی"]);}
      flow={...flow,stage:"date",resourceId:chosen.id,resourceName:chosen.name,dates};
      await savePublicBookingFlow(pool,platform,update.senderId,flow);
      return sendFlow("کدام روز را می‌خواهی؟ (فقط روزهای دارای نوبت آزاد)",[...dates.map((d:any)=>d.label),"↩️ بازگشت","🏠 منوی اصلی"]);
    }
    else if(flow.stage==="date"){
      const chosen=(flow.dates||[]).find((d:any)=>normalizeBookingText(d.label)===normalizedText);
      if(!chosen)return sendFlow("یکی از روزها را انتخاب کن:",(flow.dates||[]).map((d:any)=>d.label));
      let slots=await availableBusinessSlots(pool,workspaceId,data,flow.service,chosen.iso,true,48);
      if(flow.resourceId)slots=slots.filter((x:any)=>(x.resourceIds||[]).map(String).includes(String(flow.resourceId)));
      if(!slots.length){
        const dates=await availableBookingDates(pool,workspaceId,data,flow.service,true,flow.resourceId||"");
        if(!dates.length){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("در ۱۴ روز آینده زمان آزادی نیست. برای هماهنگی با مجموعه تماس بگیر.",["☎️ تماس با ما","🏠 منوی اصلی"]);}
        flow={...flow,dates};await savePublicBookingFlow(pool,platform,update.senderId,flow);
        return sendFlow("این روز دیگر زمان آزاد ندارد. یکی از روزهای دارای نوبت را انتخاب کن:",[...dates.map((d:any)=>d.label),"🏠 منوی اصلی"]);
      }
      flow={...flow,stage:"slot",slots:slots.slice(0,12)};
      await savePublicBookingFlow(pool,platform,update.senderId,flow);
      return sendFlow("زمان‌های آزاد "+chosen.label+" برای «"+flow.serviceName+"»:",[...flow.slots.map((x:any)=>x.label),"↩️ بازگشت","🏠 منوی اصلی"]);
    }
    else if(flow.stage==="slot"){
      const slot=(flow.slots||[]).find((x:any)=>normalizeBookingText(x.label)===normalizedText);
      if(!slot)return sendFlow("یکی از زمان‌های آزاد را انتخاب کن:",(flow.slots||[]).map((x:any)=>x.label));
      flow={...flow,stage:"name",selectedSlot:slot};
      await savePublicBookingFlow(pool,platform,update.senderId,flow);
      return sendFlow("زمان انتخاب شد: "+slot.label+"\nنام و نام خانوادگی‌ات را بفرست:",update.displayName?["همین نام: "+update.displayName,"🏠 منوی اصلی"]:["🏠 منوی اصلی"]);
    }
    else if(flow.stage==="name"){
      const name=update.text.trim().replace(/^همین نام:\s*/,"").slice(0,80);
      if(name.length<2)return sendFlow("نام و نام خانوادگی را بفرست:",[]);
      flow={...flow,stage:"confirm",customerName:name};
      await savePublicBookingFlow(pool,platform,update.senderId,flow);
      const dep=bookingDeposit(data,flow.service);
      return sendFlow((verifiedPhone?"شماره موبایل دریافت و تأیید شده است ✅\n":"")+"درخواست رزرو ثبت شود؟\nنام: "+name+"\nخدمت: "+flow.serviceName+(flow.resourceName?"\nگزینه: "+flow.resourceName:"")+"\nزمان: "+flow.selectedSlot.label+"\nمدت: "+bookingDuration(flow.service,Number(data.booking.slotMinutes)||30)+" دقیقه"+(dep.required?"\n"+depositInstructionsText(dep,dep.amountMinor):"")+"\nبرای ثبت، «بله» و برای لغو «خیر» را بفرست.",["بله","خیر","🏠 منوی اصلی"]);
    }
    else if(flow.stage==="confirm"){
      if(/^(خیر|نه|لغو|بیخیال)$/.test(normalizedText)){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("درخواست رزرو لغو شد.",["📅 رزرو وقت","🏠 منوی اصلی"]);}
      if(!/^(بله|آره|اره|تایید|تأیید|ثبت)$/.test(normalizedText)){
        const earlyReference=extractDepositReference(update.text);
        if(earlyReference){await savePublicBookingFlow(pool,platform,update.senderId,{...flow,depositReference:earlyReference});return sendFlow("کد پیگیری را نگه داشتم ✅\nبرای ثبت رزرو «بله» و برای لغو «خیر» را بفرست.",["بله","خیر"]);}
        return sendFlow("برای ثبت «بله» و برای لغو «خیر» را بفرست.",["بله","خیر"]);
      }
      flow={...flow,stage:"phone",...(verifiedPhone?{customerPhone:verifiedPhone}:{})};
      await savePublicBookingFlow(pool,platform,update.senderId,flow);
      if(!verifiedPhone)return sendFlow("برای نهایی‌کردن نوبت، دکمه «📱 ارسال شماره موبایل» را بزن؛ اگر کار نکرد شماره‌ات را تایپ کن.",["لغو رزرو","🏠 منوی اصلی"],true);
      // fall through to phone completion below
      flow.stage="phone";
    }
    if(flow&&flow.stage==="phone"){
      if(/^(لغو رزرو|لغو|انصراف)$/.test(normalizedText)){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("درخواست رزرو لغو شد.",["📅 رزرو وقت","🏠 منوی اصلی"]);}
      const manualPhone=!update.contact&&!flow.customerPhone?normalizeIranMobile(update.text):"";
      if(!update.contact&&!flow.customerPhone&&!manualPhone)return sendFlow("دکمه «📱 ارسال شماره موبایل» را بزن؛ اگر کار نکرد، شماره موبایلت را همین‌جا تایپ کن (مثل 09123456789).",["لغو رزرو","🏠 منوی اصلی"],true);
      const phone=update.contact?(update.contact.invalid?"":normalizeIranMobile(update.contact.phone)):normalizeIranMobile(String(flow.customerPhone||manualPhone||""));
      if(!phone)return sendFlow("شماره معتبر نیست؛ دکمه ارسال شماره را بزن یا شماره را درست تایپ کن.",["لغو رزرو","🏠 منوی اصلی"],true);
      const phoneManual=Boolean(manualPhone)||flow.phoneManual===true;
      flow={...flow,customerPhone:phone,phoneManual};
      const phoneStored=phoneManual?await storePublicManualPhone(pool,platform,update.senderId,phone):await storePublicVerifiedPhone(pool,platform,update.senderId,phone);
      if(!phoneStored&&verifiedPhone!==phone){console.error("Public bot booking aborted: verified phone not stored on session",JSON.stringify({platform,workspaceId}));await savePublicBookingFlow(pool,platform,update.senderId,{...flow,stage:"confirm",customerPhone:phone});return sendFlow("شماره موبایل دریافت شد ✅\nثبت رزرو به‌دلیل خطای سیستمی انجام نشد؛ زمان انتخابی پر نشده است. چند لحظه دیگر دوباره «بله» را بزن.",["بله","خیر","🏠 منوی اصلی"]);}
      const slot=flow.selectedSlot,dep=bookingDeposit(data,flow.service);
      if(!(new Date(slot.startsAt).getTime()>Date.now())){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("زمان انتخاب‌شده گذشته است؛ دوباره «📅 رزرو وقت» را بزن تا زمان‌های آزاد را ببینی.",["📅 رزرو وقت","🏠 منوی اصلی"]);}
      if(dep.error){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow(dep.error,["🏠 منوی اصلی"]);}
      const client=await pool.connect();
      try{
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))",[workspaceId+":booking-resources"]);
        // Idempotency (migration 0055): a retried confirm for the same
        // sender+service+slot+phone must land on the existing reservation,
        // not create a second one. Checked before the quota guard so a
        // duplicate retry at the monthly limit still reads as booked.
        let idempotencyKey=await bookingIdempotencyKey([workspaceId,platform,update.senderId,flow.serviceId,slot.startsAt,phone]);
        let idempotencySupported=true;
        const findByIdempotencyKey=async(key:string)=>{
          await client.query("SAVEPOINT booking_idempotency_lookup");
          try{
            const r=await client.query("SELECT id,status,deposit_status FROM public.business_reservations WHERE workspace_id=$1 AND idempotency_key=$2 LIMIT 1",[workspaceId,key]);
            await client.query("RELEASE SAVEPOINT booking_idempotency_lookup");
            return r.rows[0]||null;
          }catch(error){
            await client.query("ROLLBACK TO SAVEPOINT booking_idempotency_lookup").catch(()=>{});
            await client.query("RELEASE SAVEPOINT booking_idempotency_lookup").catch(()=>{});
            if(String((error as any)?.code||"")==="42703"){idempotencySupported=false;return null;}
            throw error;
          }
        };
        const alreadyBooked=async(existing:any)=>{
          await client.query("COMMIT");
          console.error("Central booking confirm was a duplicate, returning existing reservation",JSON.stringify({platform,workspaceId,reservationId:String(existing.id),status:String(existing.status||"")}));
          if(dep.required&&["pending","rejected"].includes(String(existing.deposit_status||""))){await savePublicBookingFlow(pool,platform,update.senderId,{stage:"deposit_ref",reservationId:String(existing.id)});return sendFlow("درخواستت قبلاً ثبت شده است 🌷\nخدمت: "+flow.serviceName+"\nزمان: "+slot.label+"\n\n"+depositInstructionsText(dep,dep.amountMinor),["بعداً","🏠 منوی اصلی"],false,dep.gatewayLink);}
          await savePublicBookingFlow(pool,platform,update.senderId,null);
          return sendFlow("درخواستت قبلاً ثبت شده است 🌷\nخدمت: "+flow.serviceName+"\nزمان: "+slot.label+"\nوضعیت را از «📋 رزروهای من» ببین.",["📋 رزروهای من","🏠 منوی اصلی"]);
        };
        const existing=await findByIdempotencyKey(idempotencyKey);
        if(existing&&String(existing.status)!=="cancelled")return alreadyBooked(existing);
        // Rebooking the same slot after a cancellation: derive a fresh key
        // chained from the cancelled row so the unique index allows it.
        if(existing)idempotencyKey=await bookingIdempotencyKey([idempotencyKey,String(existing.id)]);
        // Monthly quota + phone block (migration 0055 app_booking_guard).
        const monthlyLimit=await workspaceMonthlyReservationLimit(client,workspaceId);
        let guardStatus: string;
        try{guardStatus=await checkBookingGuard(client,workspaceId,phone,monthlyLimit);}
        catch(error){console.error("Central booking guard threw, trying definer insert",JSON.stringify({platform,workspaceId,code:String((error as any)?.code||""),message:String((error as any)?.message||error).slice(0,300)}));guardStatus="forbidden";}
        if(guardStatus==="phone_blocked"||guardStatus==="quota_exceeded"){
          await client.query("ROLLBACK");
          if(guardStatus==="phone_blocked"){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("ثبت نوبت با این شماره توسط مجموعه مسدود شده است. برای پیگیری با مجموعه تماس بگیر.",["☎️ تماس با ما","🏠 منوی اصلی"]);}
          if(guardStatus==="quota_exceeded"){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("سهمیه رزرو ماهانه این کسب‌وکار تکمیل شده است. برای ادامه با مدیر مجموعه تماس بگیر.",["☎️ تماس با ما","🏠 منوی اصلی"]);}
        }
        // 'forbidden' here usually means the RLS request context did
        // not reach this pooled transaction (Bale/Rubika confirm);
        // the SECURITY DEFINER insert below (migration 0058) validates
        // the verified-phone session itself, so do not abort yet.
        if(guardStatus==="forbidden")console.error("Central booking guard forbade the caller context, trying definer insert",JSON.stringify({platform,workspaceId,serviceId:flow.serviceId}));
        const groups=bookingResourceGroupsForService(data,flow.service);
        let selectedResources:any=null;
        try{selectedResources=await findAvailableBookingResources(client,workspaceId,groups,new Date(slot.startsAt),new Date(slot.endsAt),true);}
        catch(error){console.error("Central booking resource check threw, using offered slot resources",JSON.stringify({platform,workspaceId,code:String((error as any)?.code||""),message:String((error as any)?.message||error).slice(0,300)}));selectedResources=groups.map((g:any[])=>g[0]).filter(Boolean);if(!selectedResources.length)selectedResources=null;}
        if(!selectedResources){await client.query("ROLLBACK");await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("این زمان همین الان رزرو شد. دوباره «رزرو وقت» را بزن.",["📅 رزرو وقت","🏠 منوی اصلی"]);}
        const primary=selectedResources[0];
        const reservationId=crypto.randomUUID();
        // SECURITY DEFINER insert (migration 0058): validates the
        // verified-phone public-bot session itself instead of depending
        // on RLS request context reaching this transaction. Falls back
        // to the legacy guarded insert when 0058 is not applied (42883).
        let definerResult:any=null;
        await client.query("SAVEPOINT booking_definer_insert");
        try{
          const r=await client.query("SELECT id,status,deposit_status,created,guard_status FROM public.app_create_public_bot_reservation($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)",[reservationId,workspaceId,platform,update.senderId,flow.customerName||update.displayName||"مشتری",phone,flow.serviceId,flow.serviceName,slot.startsAt,slot.endsAt,String(data.booking.notes||""),primary.id,primary.name||null,selectedResources.map((r:any)=>String(r.id)),primary.bufferBeforeMinutes||0,primary.bufferAfterMinutes||0,dep.confirmationMode,dep.amountMinor,dep.required?"pending":"not_required",idempotencySupported?idempotencyKey:null,monthlyLimit]);
          await client.query("RELEASE SAVEPOINT booking_definer_insert");
          definerResult=r.rows[0]||null;
        }catch(error){
          await client.query("ROLLBACK TO SAVEPOINT booking_definer_insert").catch(()=>{});
          await client.query("RELEASE SAVEPOINT booking_definer_insert").catch(()=>{});
          console.error("Definer reservation insert failed, legacy insert fallback",JSON.stringify({platform,workspaceId,code:String((error as any)?.code||""),constraint:String((error as any)?.constraint||""),message:String((error as any)?.message||error).slice(0,300)}));
        }
        if(definerResult){
          if(definerResult.guard_status==="phone_blocked"){await client.query("ROLLBACK");await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("ثبت نوبت با این شماره توسط مجموعه مسدود شده است. برای پیگیری با مجموعه تماس بگیر.",["☎️ تماس با ما","🏠 منوی اصلی"]);}
          if(definerResult.guard_status==="quota_exceeded"){await client.query("ROLLBACK");await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("سهمیه رزرو ماهانه این کسب‌وکار تکمیل شده است. برای ادامه با مدیر مجموعه تماس بگیر.",["☎️ تماس با ما","🏠 منوی اصلی"]);}
          if(definerResult.guard_status!=="ok"||!definerResult.id){await client.query("ROLLBACK");console.error("Definer reservation insert forbade caller",JSON.stringify({platform,workspaceId,guardStatus:String(definerResult.guard_status||"")}));await savePublicBookingFlow(pool,platform,update.senderId,{...flow,stage:"confirm",customerPhone:phone});return sendFlow("شماره موبایل دریافت شد ✅\nثبت رزرو به‌دلیل خطای سیستمی انجام نشد؛ زمان انتخابی پر نشده است. چند لحظه دیگر دوباره «بله» را بزن.",["بله","خیر","🏠 منوی اصلی"]);}
          const bookedId=String(definerResult.id);
          await client.query("COMMIT");
          const notifyManager=async()=>{try{await notifyManagementWorkspace(pool,env,workspaceId,"📅 درخواست رزرو جدید از ربات\nمشتری: "+(flow.customerName||"مشتری")+"\nموبایل تأییدشده: "+phone+"\nخدمت: "+flow.serviceName+"\nزمان: "+slot.label+"\nوضعیت: در انتظار تأیید",[[{text:"تایید نوبت "+bookedId},{text:"لغو نوبت "+bookedId}],[{text:"📅 نوبت‌های در انتظار"}]]);}catch(error){console.error("Management notification failed after booking commit",error);}};
          if(dep.required&&["pending","rejected"].includes(String(definerResult.deposit_status||""))){
            if(flow.depositReference){let submitted:any={ok:false};try{submitted=await submitDepositReceipt(pool,{scope:"central-early-code",workspaceId,channel:platform,externalCustomerId:update.senderId,reservationId:bookedId,reference:String(flow.depositReference)});}catch(error){console.error("Early deposit receipt submit failed after booking commit",error);}if(submitted.ok){await savePublicBookingFlow(pool,platform,update.senderId,null);await sendFlow("شماره موبایل دریافت شد ✅\nدرخواستت ثبت شد 🌷\nخدمت: "+flow.serviceName+"\nزمان: "+slot.label+"\n✅ کد پیگیری بیعانه هم ثبت شد: "+flow.depositReference+"\nوضعیت نوبت: در انتظار بررسی بیعانه",["📋 رزروهای من","🏠 منوی اصلی"]);deferBotWork(notifyManager());return true;}}
            await savePublicBookingFlow(pool,platform,update.senderId,{stage:"deposit_ref",reservationId:bookedId});await sendFlow("شماره موبایل دریافت شد ✅\n"+(definerResult.created?"درخواستت ثبت شد 🌷":"درخواستت قبلاً ثبت شده است 🌷")+"\nخدمت: "+flow.serviceName+"\nزمان: "+slot.label+"\n\n"+depositInstructionsText(dep,dep.amountMinor),["بعداً","🏠 منوی اصلی"],false,dep.gatewayLink);deferBotWork(notifyManager());return true;
          }
          await savePublicBookingFlow(pool,platform,update.senderId,null);
          await sendFlow("شماره موبایل دریافت شد ✅\nدرخواستت ثبت شد 🌷\nخدمت: "+flow.serviceName+"\nزمان: "+slot.label+"\nبه‌محض تأیید مجموعه همین‌جا خبر می‌دهیم.",["📅 رزرو وقت","🏠 منوی اصلی"]);
          deferBotWork(notifyManager());return true;
        }
        // Definer unavailable/failed: legacy insert is still gated by the
        // public-bot RLS policy itself, so try it even when the guard
        // context read 'forbidden'; a real denial surfaces in the catch.
        if(guardStatus!=="ok"&&guardStatus!=="forbidden"){await client.query("ROLLBACK");await savePublicBookingFlow(pool,platform,update.senderId,{...flow,stage:"confirm",customerPhone:phone});return sendFlow("شماره موبایل دریافت شد ✅\nثبت رزرو به‌دلیل خطای سیستمی انجام نشد؛ زمان انتخابی پر نشده است. چند لحظه دیگر دوباره «بله» را بزن.",["بله","خیر","🏠 منوی اصلی"]);}
        const insertReservation=(key:string|null)=>client.query("INSERT INTO public.business_reservations(id,workspace_id,channel,external_customer_id,customer_name,customer_phone,service_id,service_name,starts_at,ends_at,status,notes,resource_id,resource_name,resource_ids,buffer_before_minutes,buffer_after_minutes,phone_verified_at,confirmation_mode,deposit_amount_minor,deposit_status,source"+(key?",idempotency_key":"")+") VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'requested',$11,$12,$13,$14,$15,$16,"+(phoneManual?"NULL":"now()")+",$17,$18,$19,$20"+(key?",$21":"")+")",[reservationId,workspaceId,platform,update.senderId,flow.customerName||update.displayName||"مشتری",phone,flow.serviceId,flow.serviceName,slot.startsAt,slot.endsAt,String(data.booking.notes||""),primary.id,primary.name||null,selectedResources.map((r:any)=>String(r.id)),primary.bufferBeforeMinutes||0,primary.bufferAfterMinutes||0,dep.confirmationMode,dep.amountMinor,dep.required?"pending":"not_required","central_bot",...(key?[key]:[])]);
        await client.query("SAVEPOINT booking_insert");
        try{
          await insertReservation(idempotencySupported?idempotencyKey:null);
          await client.query("RELEASE SAVEPOINT booking_insert");
        }catch(error){
          await client.query("ROLLBACK TO SAVEPOINT booking_insert").catch(()=>{});
          await client.query("RELEASE SAVEPOINT booking_insert").catch(()=>{});
          if(isBookingIdempotencyConflict(error)){
            // Lost a race with a concurrent confirm of the same booking:
            // that row is the booking; anything else 23505 is slot-taken
            // and falls through to the outer catch below.
            const raced=await findByIdempotencyKey(idempotencyKey);
            if(raced&&String(raced.status)!=="cancelled")return alreadyBooked(raced);
            if(raced){idempotencyKey=await bookingIdempotencyKey([idempotencyKey,String(raced.id)]);await insertReservation(idempotencyKey);}
            else throw error;
          }else if(String((error as any)?.code||"")==="42703"){
            // Migration 0055 not applied yet: book without the key.
            console.error("Idempotency column missing, booking without key (migration 0055 applied?)",JSON.stringify({platform,workspaceId}));
            await insertReservation(null);
          }else throw error;
        }
        await client.query("COMMIT");
        const notifyManagerLegacy=async()=>{try{await notifyManagementWorkspace(pool,env,workspaceId,"📅 درخواست رزرو جدید از ربات\nمشتری: "+(flow.customerName||"مشتری")+"\nموبایل تأییدشده: "+phone+"\nخدمت: "+flow.serviceName+"\nزمان: "+slot.label+"\nوضعیت: در انتظار تأیید",[[{text:"تایید نوبت "+reservationId},{text:"لغو نوبت "+reservationId}],[{text:"📅 نوبت‌های در انتظار"}]]);}catch(error){console.error("Management notification failed after booking commit",error);}};
        if(dep.required){await savePublicBookingFlow(pool,platform,update.senderId,{stage:"deposit_ref",reservationId});await sendFlow("شماره موبایل دریافت شد ✅\nدرخواستت ثبت شد 🌷\nخدمت: "+flow.serviceName+"\nزمان: "+slot.label+"\n\n"+depositInstructionsText(dep,dep.amountMinor),["بعداً","🏠 منوی اصلی"],false,dep.gatewayLink);deferBotWork(notifyManagerLegacy());return true;}
        await savePublicBookingFlow(pool,platform,update.senderId,null);
        await sendFlow("شماره موبایل دریافت شد ✅\nدرخواستت ثبت شد 🌷\nخدمت: "+flow.serviceName+"\nزمان: "+slot.label+"\nبه‌محض تأیید مجموعه همین‌جا خبر می‌دهیم.",["📅 رزرو وقت","🏠 منوی اصلی"]);
        deferBotWork(notifyManagerLegacy());return true;
      }catch(error){
        try{await client.query("ROLLBACK")}catch{}
        const info=logBookingInsertFailure("central-public-bot",error,{platform,workspaceId,serviceId:flow.serviceId});
        await savePublicBookingFlow(pool,platform,update.senderId,{...flow,stage:"confirm",customerPhone:phone});
        return sendFlow(info.slotTaken?"این زمان همین الان پر شد. برای انتخاب زمان دیگر «📅 رزرو وقت» را بزن.":"ثبت رزرو به‌دلیل خطای سیستمی انجام نشد؛ زمان انتخابی پر نشده است. چند لحظه دیگر دوباره «بله» را بزن.",["بله","خیر","🏠 منوی اصلی"]);
      }finally{client.release()}
    }
    else if(flow&&flow.stage==="deposit_ref"){
      if(/^(بعدا|بعداً|لغو|انصراف)$/.test(normalizedText)){await savePublicBookingFlow(pool,platform,update.senderId,null);return sendFlow("اشکالی ندارد؛ هر وقت پرداخت کردی از «📋 رزروهای من» کد پیگیری یا اسکرین‌شات رسید را بفرست.",["📋 رزروهای من","🏠 منوی اصلی"]);}
      const reference=(update.attachment?.caption||update.text).trim().slice(0,120);
      if(!update.attachment&&reference.length<4)return sendFlow("کد پیگیری پرداخت را بفرست، یا اسکرین‌شات رسید را همین‌جا ارسال کن، یا «بعداً» را بزن:",["بعداً"]);
      const submitted=await submitDepositReceipt(pool,{scope:"central-deposit-ref",workspaceId,channel:platform,externalCustomerId:update.senderId,reservationId:flow.reservationId,reference,attachment:update.attachment||null});
      if(!submitted.ok)return sendFlow("رسید برای این نوبت قابل ثبت نبود؛ از «📋 رزروهای من» وضعیت را بررسی کن و کد پیگیری را دوباره بفرست.",["📋 رزروهای من","🏠 منوی اصلی"]);
      if(!submitted.duplicate)deferBotWork(notifyManagementWorkspace(pool,env,workspaceId,"💳 رسید بیعانه جدید (ربات مرکزی)\nمشتری: "+(submitted.customerName||update.displayName||"مشتری")+"\nخدمت: "+(submitted.serviceName||"نوبت")+"\n"+(update.attachment?"اسکرین‌شات رسید ارسال شد.\n":"")+(reference?"کد پیگیری: "+reference+"\n":"")+"وضعیت: در انتظار بررسی بیعانه\nبرای بررسی به بخش نوبت‌ها مراجعه کن."));
      await savePublicBookingFlow(pool,platform,update.senderId,null);
      return sendFlow("✅ کد پیگیری بیعانه ثبت شد"+(reference?"\nکد پیگیری: "+reference:"")+"\nوضعیت نوبت: در انتظار بررسی بیعانه 🌷\nبه‌محض تأیید مجموعه همین‌جا خبر می‌دهیم. وضعیت را از «📋 رزروهای من» ببین.",["📋 رزروهای من","🏠 منوی اصلی"]);
    }
  }
  // Flow-less tracking code: customer tapped «بعداً»/checked bookings first,
  // then sent the code as a plain message. Attach it to their pending deposit.
  const flowlessReference=!flow&&!update.attachment?extractDepositReference(update.text):null;
  if(flowlessReference){
    const pendingDeposit=await pool.query("SELECT id FROM public.business_reservations WHERE workspace_id=$1 AND channel=$2 AND external_customer_id=$3 AND deposit_status IN ('pending','rejected') ORDER BY starts_at DESC LIMIT 1",[workspaceId,platform,update.senderId]);
    if(pendingDeposit.rowCount){
      const submitted=await submitDepositReceipt(pool,{scope:"central-flowless-code",workspaceId,channel:platform,externalCustomerId:update.senderId,reservationId:String(pendingDeposit.rows[0].id),reference:flowlessReference});
      if(submitted.ok){
        if(!submitted.duplicate)deferBotWork(notifyManagementWorkspace(pool,env,workspaceId,"💳 رسید بیعانه جدید (ربات مرکزی)\nمشتری: "+(submitted.customerName||update.displayName||"مشتری")+"\nخدمت: "+(submitted.serviceName||"نوبت")+"\nکد پیگیری: "+flowlessReference+"\nوضعیت: در انتظار بررسی بیعانه\nبرای بررسی به بخش نوبت‌ها مراجعه کن."));
        await sendMessage(pool,platform,token,update.chatId,"✅ کد پیگیری بیعانه ثبت شد\nکد پیگیری: "+flowlessReference+"\nوضعیت نوبت: در انتظار بررسی بیعانه 🌷",publicBotKeyboard(false,verifiedPhone));return true;
      }
      await sendMessage(pool,platform,token,update.chatId,"ثبت کد پیگیری انجام نشد؛ از «📋 رزروهای من» وضعیت را بررسی کن و دوباره بفرست.",publicBotKeyboard(false,verifiedPhone));return true;
    }
  }
  if(/رزروهای من|رزروهایم|نوبت من|پیگیری رزرو/.test(normalizedText)||update.attachment){
    const mine=await pool.query("SELECT id,service_name,starts_at,status,channel,source,external_customer_id,conversation_id,channel_account_id,deposit_status,deposit_amount_minor FROM public.business_reservations WHERE workspace_id=$1 AND channel=$2 AND external_customer_id=$3 ORDER BY starts_at DESC LIMIT 10",[workspaceId,platform,update.senderId]);
    if(update.attachment){
      const pending=mine.rows.find((r:any)=>["pending","rejected"].includes(String(r.deposit_status)));
      if(pending){
        const submitted=await submitDepositReceipt(pool,{scope:"central-receipt-photo",workspaceId,channel:platform,externalCustomerId:update.senderId,reservationId:String(pending.id),reference:update.attachment.caption.slice(0,120),attachment:update.attachment});
        if(submitted.ok){
          if(!submitted.duplicate)deferBotWork(notifyManagementWorkspace(pool,env,workspaceId,"💳 اسکرین‌شات رسید بیعانه جدید (ربات مرکزی)\nمشتری: "+(submitted.customerName||"مشتری")+"\nخدمت: "+pending.service_name+"\nوضعیت: در انتظار بررسی بیعانه\nبرای بررسی به بخش نوبت‌ها مراجعه کن."));
          await sendMessage(pool,platform,token,update.chatId,"✅ اسکرین‌شات رسید بیعانه ثبت شد\nوضعیت نوبت: در انتظار بررسی بیعانه 🌷",publicBotKeyboard(false,verifiedPhone));return true;
        }
      }
      await sendMessage(pool,platform,token,update.chatId,"نوبتِ در انتظار بیعانه‌ای برای الصاق این عکس پیدا نشد. وضعیت نوبت‌ها:",publicBotKeyboard(false,verifiedPhone));
    }
    const tz=String(info.timezone||"Asia/Tehran");
    const pendingDepositRow=mine.rows.find((r:any)=>["pending","rejected"].includes(String(r.deposit_status)));
    if(pendingDepositRow)await savePublicBookingFlow(pool,platform,update.senderId,{stage:"deposit_ref",reservationId:String(pendingDepositRow.id)});
    const text=mine.rowCount?"📋 رزروهای شما:\n\n"+mine.rows.map((r:any)=>formatReservationLine(r,tz)).join("\n\n")+(pendingDepositRow?"\n\nبرای بیعانه: کد پیگیری را بفرست یا اسکرین‌شات رسید را همین‌جا ارسال کن.":""):"هنوز رزروی با این حساب ثبت نشده است.";
    await sendMessage(pool,platform,token,update.chatId,text,publicBotKeyboard(false,verifiedPhone));return true;
  }
  let answer="";
  if(/^(?:\/start|شروع|منو|منوی اصلی|🏠 منوی اصلی|خانه)$/.test(normalized)){
    answer="سلام "+(update.displayName||"دوست عزیز")+" 🌷\nبه "+businessName+" خوش آمدی.\n"+(String(info.intro||"").trim()?String(info.intro).trim()+"\n\n":"")+
      "از گزینه‌های زیر برای آشنایی با مجموعه استفاده کن.\n"+
      "برای رزرو، دکمه «📅 رزرو وقت» را بزن؛ همه مراحل همین‌جا داخل ربات انجام می‌شود.";
  }else if(/^(?:🛍️?\s*)?(?:محصولات|محصولات و خدمات|کالاها|کاتالوگ)$/.test(normalized)){
    const lines=items.slice(0,18).map((item:any)=>{
      const price=String(item.price||"").trim();
      const itemUrl=publicStorefrontItemUrl(env,workspaceSlug,publicCatalogItemId(item));
      return "• "+String(item.name).slice(0,100)+(price?" — "+price+" "+String(item.priceUnit||""):"")+(itemUrl?"\n"+itemUrl:"");
    });
    answer=lines.length?"فهرست محصولات و خدمات "+businessName+":\n\n"+lines.join("\n\n"):"هنوز محصول یا خدمتی برای نمایش ثبت نشده است.";
    if(storefront)answer+="\n\nبرای مشاهده همه موارد و ثبت سفارش:\n"+storefront;
  }else if(/^(?:📅\s*)?(?:خدمات قابل رزرو|خدمات رزرو|نوبت|رزرو)$/.test(normalized)){
    answer=services.length?"خدمات قابل رزرو:\n\n"+services.slice(0,18).map((item:any)=>{
      const itemUrl=publicStorefrontItemUrl(env,workspaceSlug,String(item.id||""));
      return "• "+String(item.name)+(item.duration?" — "+item.duration+" دقیقه":"")+(item.price?" — "+item.price+" "+String(item.priceUnit||""):"")+(itemUrl?"\n"+itemUrl:"");
    }).join("\n\n"):"در حال حاضر خدمتی برای رزرو آنلاین ثبت نشده است.";
    answer+="\n\nبرای ثبت نوبت دکمه «📅 رزرو وقت» را بزن.";
  }else if(/^(?:🕒\s*)?(?:ساعات کاری|ساعت کاری|زمان فعالیت)$/.test(normalized)){
    answer=hours.length?"ساعات کاری "+businessName+":\n"+hours.map((item:any)=>String(item.day||"")+" — "+String(item.open||"")+" تا "+String(item.close||"")).join("\n"):"ساعات کاری هنوز ثبت نشده است.";
  }else if(/^(?:☎️?\s*)?(?:تماس با ما|اطلاعات تماس|تماس)$/.test(normalized)){
    const fields=[["تلفن",info.phone],["واتساپ",info.whatsapp],["نشانی",info.address],["وب‌سایت",info.website],["اینستاگرام",info.instagram]].filter((entry:any)=>String(entry[1]||"").trim());
    answer=fields.length?"راه‌های ارتباط با "+businessName+":\n"+fields.map((entry:any)=>entry[0]+": "+entry[1]).join("\n"):"اطلاعات تماس هنوز ثبت نشده است.";
  }else if(/^(?:🌐\s*)?(?:باز کردن صفحه کسب‌وکار|صفحه کسب‌وکار|سفارش|ثبت سفارش|خرید|پیگیری سفارش|رزرو آنلاین|ثبت نوبت)$/.test(normalized)){
    answer=storefront?"برای ادامه از صفحه رسمی "+businessName+" استفاده کن:\n"+storefront:"صفحه عمومی این کسب‌وکار در دسترس نیست.";
  }else{
    const selected=items.find((item:any)=>normalizeText(String(item.name||""))===normalized);
    if(selected){
      const selectedUrl=publicStorefrontItemUrl(env,workspaceSlug,String(selected.id||""));
      answer=String(selected.name)+"\n"+String(selected.description||"").trim()+
        (selected.price?"\nقیمت: "+selected.price+" "+String(selected.priceUnit||""):"")+
        (selected.duration?"\nمدت: "+selected.duration+" دقیقه":"")+
        (selectedUrl?"\n\nمشاهده همین مورد و ثبت سفارش یا رزرو:\n"+selectedUrl:"");
      if(storefront&&!selectedUrl)answer+="\n\nصفحه کامل کسب‌وکار:\n"+storefront;
    }else{
      const knowledge=(Array.isArray(data.knowledgeItems)?data.knowledgeItems:[]).find((item:any)=>item?.enabled!==false&&item?.title&&item?.content&&normalizeText(String(item.title)).includes(normalized));
      answer=knowledge?String(knowledge.content).slice(0,3000):
        "برای مشاهده محصولات، خدمات، ساعات کاری و راه‌های ارتباطی از دکمه‌های زیر استفاده کن."+
        (storefront?"\n\nصفحه کامل کسب‌وکار:\n"+storefront:"");
    }
  }
  const managerAccount=await pool.query("SELECT 1 FROM public.management_channel_accounts WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,update.senderId]);
  await sendMessage(pool,platform,token,update.chatId,answer,publicBotKeyboard(Boolean(managerAccount.rowCount),verifiedPhone));
  return true;
}

async function handlePublicBotMessage(
  pool:Pool,platform:Platform,token:string,update:{senderId:string;chatId:string;text:string;username:string|null;displayName:string|null;contact?:{phone:string;invalid:boolean}|null;attachment?:{fileId:string;messageId:string;caption:string}|null},
  env:Env,slugHint?:string,setContext?:(patch:{publicSlug?:string})=>void
) {
  // run() installs the keypad scope for the whole request (inner seeds
  // it from the loaded session; the error reply below reads it too).
  // enterWith is not implemented in Workers and threw on every /start.
  return centralKeypadScope.run({senderId:update.senderId,knownSig:null}, async () => {
  try {
    return await handlePublicBotMessageInner(pool,platform,token,update,env,slugHint,setContext);
  } catch (error) {
    // Never go silent mid-booking: log, reset the flow, answer with main menu.
    console.error("Public bot message handling failed",JSON.stringify({platform,cause:error instanceof Error?error.message:String(error),code:String((error as any)?.code||""),stack:error instanceof Error?String(error.stack||"").slice(0,500):""}));
    await savePublicBookingFlow(pool,platform,update.senderId,null);
    await sendMessage(pool,platform,token,update.chatId,"متأسفانه در ثبت درخواست خطایی پیش آمد. لطفاً دوباره «📅 رزرو وقت» را بزن یا از منوی اصلی ادامه بده.",publicBotKeyboard()).catch(()=>undefined);
    return true;
  }
  });
}

async function sendOrderImage(platform:Platform,token:string,chatId:string,dataUrl:string,caption:string){
  const match=dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if(!match)return;
  const mime=`image/${match[1]}`;
  const bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));
  const blob=new Blob([bytes],{type:mime});
  if(platform==="rubika"){
    const requested=await callBot(platform,token,"requestSendFile",{type:"Image"});
    const uploadUrl=String(requested.upload_url||"");
    if(!uploadUrl)return;
    const form=new FormData();form.append("file",blob,`order-item.${match[1]==="jpeg"?"jpg":match[1]}`);
    const uploaded=await fetch(uploadUrl,{method:"POST",body:form});
    const result=await uploaded.json() as Record<string,any>;
    if(!uploaded.ok||!result.file_id)throw new Error("بارگذاری تصویر سفارش در روبیکا انجام نشد.");
    await callBot(platform,token,"sendFile",{chat_id:chatId,file_id:result.file_id,text:caption});
    return;
  }
  const form=new FormData();form.append("chat_id",chatId);form.append("photo",blob,`order-item.${match[1]==="jpeg"?"jpg":match[1]}`);form.append("caption",caption);
  const base=platform==="telegram"?`https://api.telegram.org/bot${token}`:`https://tapi.bale.ai/bot${token}`;
  const response=await fetch(base+"/sendPhoto",{method:"POST",body:form});
  const result=await response.json() as Record<string,any>;
  if(!response.ok||result.ok!==true)throw new Error("ارسال تصویر سفارش ناموفق بود.");
}
function normalizeText(value: string) {
  return value.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[ي]/g, "ی").replace(/[ك]/g, "ک").replace(/\s+/g, " ").trim().toLowerCase();
}
async function workspacesForUser(pool: Pool, userId: string) {
  const result = await pool.query(`SELECT DISTINCT w.id,w.name,w.created_at,
      CASE WHEN w.owner_user_id=$1 THEN 'owner' ELSE m.role END AS role
    FROM public.workspaces w
    LEFT JOIN public.workspace_members m ON m.workspace_id=w.id AND m.user_id=$1
    WHERE w.owner_user_id=$1 OR (m.user_id=$1 AND m.role IN ('owner','admin','manager'))
    ORDER BY w.created_at,w.name`, [userId]);
  return result.rows;
}
async function workspaceForUser(pool: Pool, userId: string, platform?: Platform, externalUserId?: string) {
  const workspaces = await workspacesForUser(pool,userId);
  if (!workspaces.length) return null;
  if (platform && externalUserId) {
    const active = await pool.query(`SELECT active_workspace_id FROM public.management_channel_accounts
      WHERE platform=$1 AND external_user_id=$2 AND user_id=$3 LIMIT 1`,[platform,externalUserId,userId]);
    const selected = workspaces.find((item:any)=>String(item.id)===String(active.rows[0]?.active_workspace_id||""));
    if (selected) return selected;
    await pool.query(`UPDATE public.management_channel_accounts SET active_workspace_id=$3
      WHERE platform=$1 AND external_user_id=$2 AND user_id=$4`,[platform,externalUserId,workspaces[0].id,userId]);
  }
  return workspaces[0];
}
async function createFirstWorkspace(pool:Pool,userId:string,platform:Platform,externalUserId:string,name:string) {
  const cleanName=name.replace(/\s+/g," ").trim().slice(0,120);
  if(cleanName.length<2)throw new Error("نام فضای کاری باید حداقل دو نویسه باشد.");
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const existing=await client.query(`SELECT DISTINCT w.id,w.name,w.created_at FROM public.workspaces w LEFT JOIN public.workspace_members m ON m.workspace_id=w.id AND m.user_id=$1
      WHERE w.owner_user_id=$1 OR (m.user_id=$1 AND m.role IN ('owner','admin','manager'))
      ORDER BY w.created_at LIMIT 1`,[userId]);
    if(existing.rowCount){
      await client.query("ROLLBACK");
      return {created:false,workspace:existing.rows[0]};
    }
    const user=await client.query('SELECT name FROM public."user" WHERE id=$1',[userId]);
    if(!user.rowCount)throw new Error("حساب کاربری پیدا نشد.");
    const plan=await client.query("SELECT id,features,max_bots,max_menus,max_visitors FROM public.license_plans WHERE code='trial-3d' AND is_active=true LIMIT 1");
    if(!plan.rowCount)throw new Error("پلن شروع رایگان در حال حاضر در دسترس نیست.");
    const workspace=await client.query(`INSERT INTO public.workspaces(owner_user_id,name,slug)
      VALUES($1,$2,'ws-'||substr(md5($1||gen_random_uuid()::text),1,20)) RETURNING id,name`,[userId,cleanName]);
    const workspaceId=String(workspace.rows[0].id);
    const profileType="general";
    await client.query(`INSERT INTO public.business_profiles(workspace_id,profile_type,display_name,configuration,is_active)
      VALUES($1,$2,$3,'{}'::jsonb,true)`,[workspaceId,profileType,cleanName]);
    const initialBusinessData={
      botBanner:"",menuItems:[],catalogItems:[],catalogCategories:[],catalogCategoriesManaged:false,knowledgeItems:[],
      businessInfo:{name:cleanName,phone:"",whatsapp:"",email:"",address:"",website:"",instagram:"",intro:"",timezone:"Asia/Tehran"},
      hours:["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"].map(day=>({day,enabled:false,open:"09:00",close:"18:00"})),
      booking:{enabled:false,slotMinutes:"30",advanceDays:"14",notes:"",resources:[],exceptions:[]},serviceDefaultsSeeded:false
    };
    await client.query(`INSERT INTO public.bots(owner_id,workspace_id,template_key,business_name,display_name,config)
      VALUES($1,$2,'general',$3,$3,jsonb_build_object('businessData',$4::jsonb))`,[userId,workspaceId,cleanName,JSON.stringify(initialBusinessData)]);
    await client.query("INSERT INTO public.workspace_ai_settings(workspace_id,enabled,updated_by) VALUES($1,false,$2) ON CONFLICT(workspace_id) DO NOTHING",[workspaceId,userId]);
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(userId));
    const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
    const entitlement=JSON.stringify({planCode:"trial-3d",planName:"رایگان ماهانه",...plan.rows[0].features,limits:{maxBots:plan.rows[0].max_bots,maxMenus:plan.rows[0].max_menus,maxVisitors:plan.rows[0].max_visitors}});
    const freePlanEnd="9999-12-31T23:59:59.999Z";
    let claim=await client.query(`INSERT INTO public.trial_claims(owner_eligibility_hash,workspace_id,owner_user_id,profile_types,status,ends_at,entitlement_snapshot)
      VALUES($1,$2,$3,ARRAY['insurance','services','products']::text[],'active',$4,$5::jsonb)
      ON CONFLICT(owner_eligibility_hash) DO NOTHING RETURNING id,ends_at`,[hash,workspaceId,userId,freePlanEnd,entitlement]);
    const isNewClaim=Boolean(claim.rowCount);
    if(!claim.rowCount)claim=await client.query("SELECT id,ends_at FROM public.trial_claims WHERE owner_eligibility_hash=$1",[hash]);
    if(!claim.rowCount)throw new Error("ثبت دسترسی شروع رایگان انجام نشد.");
    const claimId=claim.rows[0].id;
    await client.query(`INSERT INTO public.workspace_subscriptions(workspace_id,plan_id,status,billing_interval,currency_code,amount_minor,entitlement_snapshot,starts_at,current_period_starts_at,current_period_ends_at,trial_claim_id,created_by)
      VALUES($1,$2,'active','one_time','IRR',0,$3::jsonb,now(),now(),NULL,$4,$5)`,[workspaceId,plan.rows[0].id,entitlement,claimId,userId]);
    if(isNewClaim)await client.query("INSERT INTO public.trial_events(trial_claim_id,event_type,actor_user_id,metadata) VALUES($1,'started',$2,$3::jsonb)",[claimId,userId,JSON.stringify({source:"central_management_bot",planCode:"trial-3d"})]);
    await client.query("INSERT INTO public.subscriptions(user_id,starts_at,expires_at,created_by,workspace_id) VALUES($1,now(),$2,$1,$3) ON CONFLICT(user_id) DO NOTHING",[userId,freePlanEnd,workspaceId]);
    await client.query("UPDATE public.management_channel_accounts SET active_workspace_id=$3 WHERE platform=$1 AND external_user_id=$2 AND user_id=$4",[platform,externalUserId,workspaceId,userId]);
    await client.query("COMMIT");
    return {created:true,workspace:workspace.rows[0]};
  }catch(error){await client.query("ROLLBACK").catch(()=>undefined);throw error;}
  finally{client.release();}
}
function managementKeyboard(profileType: string): {text:string}[][] {
  const compact=(rows:{text:string}[][])=>compactKeypadRows(rows.flatMap(r=>r.map(x=>x.text))).map(row=>row.map(text=>({text})));
  // Root keyboard: do not show a Home button inside the Home menu itself.
  if (profileType === "shop") return compact([
    [{ text: "📦 سفارش‌های جدید" }],
    [{ text: "📊 گزارش فروش امروز" }],
    [{ text: "📚 فهرست کالاها" }, { text: "📘 دانش کسب‌وکار" }],
    [{ text: "🤖 پاسخ هوشمند" }],
    [{ text: "🏢 اطلاعات کسب‌وکار" }],
    [{ text: "💬 صندوق پیام" }, { text: "👥 اعضای تیم" }],
    [{ text: "🏢 فضاهای کاری" }, { text: "ℹ️ راهنما" }],
  ]);
  if (profileType === "beauty") return compact([
    [{ text: "📅 نوبت‌های در انتظار" }],
    [{ text: "📊 گزارش نوبت‌های امروز" }],
    [{ text: "📚 فهرست کالاها" }, { text: "📘 دانش کسب‌وکار" }],
    [{ text: "🤖 پاسخ هوشمند" }],
    [{ text: "🏢 اطلاعات کسب‌وکار" }],
    [{ text: "💬 صندوق پیام" }, { text: "👥 اعضای تیم" }],
    [{ text: "🏢 فضاهای کاری" }, { text: "ℹ️ راهنما" }],
  ]);
  return compact([
    ...keyboard,
    [{ text: "📚 فهرست کالاها" }, { text: "📘 دانش کسب‌وکار" }],
    [{ text: "🤖 پاسخ هوشمند" }],
    [{ text: "🏢 اطلاعات کسب‌وکار" }],
    [{ text: "💬 صندوق پیام" }, { text: "👥 اعضای تیم" }],
    [{ text: "🏢 فضاهای کاری" }],
  ]);
}
async function workspaceProfileType(pool: Pool, workspaceId: string): Promise<string> {
  const result = await pool.query(`SELECT COALESCE(
    (SELECT profile_type FROM public.business_profiles WHERE workspace_id=$1 AND is_active=true ORDER BY updated_at DESC LIMIT 1),
    (SELECT template_key FROM public.bots WHERE workspace_id=$1 ORDER BY updated_at DESC LIMIT 1),
    'general'
  ) AS profile_type`, [workspaceId]);
  return String(result.rows[0]?.profile_type || "general");
}
async function showOrders(pool: Pool, workspaceId: string, profileType: string) {
  const result = await pool.query("SELECT order_number,customer_name,customer_phone,total_amount,currency,items,status,created_at FROM public.business_orders WHERE workspace_id=$1 AND status IN ('new','confirmed','processing','ready') ORDER BY created_at DESC LIMIT 12", [workspaceId]);
  if (!result.rowCount) return "سفارش فعال یا در انتظار اقدامی وجود ندارد.";
  const rows=result.rows as any[];
  const text="📦 سفارش‌های فعال و در انتظار اقدام:\n\n"+rows.map((r:any)=>{
    const items=Array.isArray(r.items)?r.items:[];
    const lines=items.map((item:any)=>`• ${item.name||"قلم سفارش"} × ${Number(item.quantity||1).toLocaleString("fa-IR")}${item.pricePending?" (قیمت نیازمند اعلام)":""}`).join("\n");
    const statusLabel=({new:"در انتظار تأیید",confirmed:"تأیید شده",processing:"در حال آماده‌سازی",ready:"آماده تحویل"} as Record<string,string>)[r.status]||r.status;
    return `شماره: ${r.order_number}\nوضعیت: ${statusLabel}\nمشتری: ${r.customer_name||"—"}\nموبایل: ${r.customer_phone||"—"}\nاقلام:\n${lines||"جزئیات ثبت نشده"}\nمبلغ: ${Number(r.total_amount||0).toLocaleString("fa-IR")} ${String(r.currency||"IRR")}`;
  }).join("\n\n");
  const actionRows=rows.flatMap((r:any)=>{
    if(r.status==="new")return [[{text:`تأیید سفارش ${r.order_number}`},{text:`لغو سفارش ${r.order_number}`}]];
    if(r.status==="confirmed")return [[{text:`شروع آماده‌سازی سفارش ${r.order_number}`},{text:`لغو سفارش ${r.order_number}`}]];
    if(r.status==="processing")return [[{text:`آماده تحویل سفارش ${r.order_number}`}]];
    if(r.status==="ready")return [[{text:`تکمیل سفارش ${r.order_number}`}]];
    return [];
  });
  const photos=rows.flatMap((r:any)=>((Array.isArray(r.items)?r.items:[]).filter((item:any)=>typeof item.image==="string"&&item.image.startsWith("data:image/")).map((item:any)=>({image:item.image,caption:`📦 ${r.order_number} · ${item.name||"تصویر قلم سفارش"}`}))));
  return {text,keyboard:[...actionRows,...managementKeyboard(profileType)],photos};
}
async function showReservations(pool: Pool, workspaceId: string) {
  const result = await pool.query("SELECT id,customer_name,customer_phone,service_name,starts_at,channel,source,external_customer_id,conversation_id,channel_account_id,deposit_status,deposit_amount_minor,deposit_reference,deposit_receipt_file_id,deposit_receipt_image FROM public.business_reservations WHERE workspace_id=$1 AND status='requested' ORDER BY starts_at LIMIT 10", [workspaceId]);
  if (!result.rowCount) return "نوبت در انتظار تأیید وجود ندارد.";
  const text="📅 نوبت‌های در انتظار تأیید:\n\n" + result.rows.map((r: any) => `مشتری: ${r.customer_name}\nموبایل: ${r.customer_phone||"—"}\nخدمت: ${r.service_name}\nزمان: ${new Date(r.starts_at).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" })}${r.deposit_status&&r.deposit_status!=="not_required"?"\nبیعانه: "+Number(r.deposit_amount_minor||0).toLocaleString("fa-IR")+" ریال ("+(DEPOSIT_STATUS_LABELS[r.deposit_status]||r.deposit_status)+")"+(r.deposit_reference?"\nکد پیگیری: "+r.deposit_reference:"")+((r.deposit_receipt_file_id||r.deposit_receipt_image)?"\n📎 اسکرین‌شات رسید ارسال شده":""):""}\nمنبع رزرو: ${reservationSourceLabel(r)}`).join("\n\n");
  const keyboardRows=result.rows.flatMap((r:any)=>[[{text:"تایید نوبت "+r.id},{text:"لغو نوبت "+r.id}]]);
  return {text,keyboard:[...keyboardRows,[{text:"📅 نوبت‌های در انتظار"},{text:"🏠 منوی اصلی"}]]};
}
async function workspaceBotData(pool:Pool,workspaceId:string,userId?:string) {
  let result=await pool.query("SELECT id,config,template_key FROM public.bots WHERE workspace_id=$1 ORDER BY updated_at DESC LIMIT 1",[workspaceId]);
  if(!result.rowCount&&userId&&await canManageWorkspace(pool,workspaceId,userId)){
    const workspace=await pool.query("SELECT owner_user_id,name FROM public.workspaces WHERE id=$1",[workspaceId]);
    if(workspace.rowCount){
      const name=String(workspace.rows[0].name||"کسب‌وکار");
      const profile=await pool.query("SELECT profile_type FROM public.business_profiles WHERE workspace_id=$1 AND is_active=true ORDER BY updated_at DESC LIMIT 1",[workspaceId]);
      const templateKey=String(profile.rows[0]?.profile_type||"general");
      const data={botBanner:"",menuItems:[],catalogItems:[],catalogCategories:[],catalogCategoriesManaged:false,knowledgeItems:[],
        businessInfo:{name,phone:"",whatsapp:"",email:"",address:"",website:"",instagram:"",intro:"",timezone:"Asia/Tehran"},
        hours:["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"].map(day=>({day,enabled:false,open:"09:00",close:"18:00"})),
        booking:{enabled:false,slotMinutes:"30",advanceDays:"14",notes:"",resources:[],exceptions:[]},serviceDefaultsSeeded:false};
      await pool.query("INSERT INTO public.bots(owner_id,workspace_id,template_key,business_name,display_name,config) VALUES($1,$2,$3,$4,$4,jsonb_build_object('businessData',$5::jsonb))",[workspace.rows[0].owner_user_id||userId,workspaceId,templateKey,name,JSON.stringify(data)]);
      await pool.query("INSERT INTO public.workspace_ai_settings(workspace_id,enabled,updated_by) VALUES($1,false,$2) ON CONFLICT(workspace_id) DO NOTHING",[workspaceId,userId]);
      result=await pool.query("SELECT id,config,template_key FROM public.bots WHERE workspace_id=$1 ORDER BY updated_at DESC LIMIT 1",[workspaceId]);
    }
  }
  if(!result.rowCount)return null;
  const config=result.rows[0].config&&typeof result.rows[0].config==="object"?result.rows[0].config:{};
  const data=config.businessData&&typeof config.businessData==="object"?config.businessData:{};
  if(!Array.isArray(data.catalogItems))data.catalogItems=[];
  if(!Array.isArray(data.knowledgeItems))data.knowledgeItems=[];
  return {botId:String(result.rows[0].id),templateKey:String(result.rows[0].template_key||"general"),data};
}
async function saveWorkspaceBotData(pool:Pool,workspaceId:string,botId:string,data:Record<string,any>) {
  const saved=await pool.query("UPDATE public.bots SET config=COALESCE(config,'{}'::jsonb)||jsonb_build_object('businessData',$3::jsonb),updated_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING id",[botId,workspaceId,JSON.stringify(data)]);
  if(!saved.rowCount)throw new Error("دستیار داخلی این فضای کاری پیدا نشد.");
}
async function showCatalog(pool:Pool,workspaceId:string,userId:string) {
  const bot=await workspaceBotData(pool,workspaceId,userId);
  const items=Array.isArray(bot?.data.catalogItems)?bot.data.catalogItems.filter((item:any)=>item&&item.available!==false):[];
  if(!items.length)return "هنوز کالا یا خدمتی در فهرست ثبت نشده است. برای افزودن بنویس:\nافزودن محصول نام محصول | قیمت به تومان\nیا\nافزودن خدمت نام خدمت | قیمت به تومان";
  return "📚 فهرست کالاها و خدمات\n\n"+items.slice(0,20).map((row:any,index:number)=>(index+1)+". "+(row.type==="service"?"خدمت":"محصول")+": "+row.name+"\nقیمت: "+(row.price?String(row.price)+" "+String(row.priceUnit||"تومان"):"نیازمند اعلام")+(row.type==="service"?"\nمدت: "+(row.duration||"۳۰")+" دقیقه":"")).join("\n\n");
}
async function showKnowledge(pool:Pool,workspaceId:string,userId:string) {
  const bot=await workspaceBotData(pool,workspaceId,userId);
  const items=Array.isArray(bot?.data.knowledgeItems)?bot.data.knowledgeItems.filter((item:any)=>item&&item.enabled!==false):[];
  if(!items.length)return "هنوز اطلاعاتی برای پاسخ‌گویی هوشمند ثبت نشده است. برای افزودن بنویس:\nثبت دانش عنوان | متن اطلاعات";
  return "📘 اطلاعات فعال کسب‌وکار\n\n"+items.slice(0,15).map((row:any,index:number)=>(index+1)+". "+row.title).join("\n");
}
async function showInbox(pool:Pool,workspaceId:string) {
  const result=await pool.query(`SELECT c.status,c.unread_count,c.last_message_at,
      COALESCE(NULLIF(trim(concat_ws(' ',v.first_name,v.last_name)),''),v.username,'مشتری') AS customer_name,
      last_message.text_body,last_message.direction
    FROM public.conversations c
    JOIN public.bots b ON b.id=c.bot_id
    LEFT JOIN public.bot_visitors v ON v.id=c.visitor_id
    LEFT JOIN LATERAL (SELECT text_body,direction FROM public.messages WHERE conversation_id=c.id ORDER BY created_at DESC LIMIT 1) last_message ON true
    WHERE b.workspace_id=$1
    ORDER BY c.last_message_at DESC NULLS LAST LIMIT 10`,[workspaceId]);
  if(!result.rowCount)return "هنوز گفت‌وگویی در صندوق پیام این فضای کاری ثبت نشده است. برای دریافت پیام مشتریان، یک کانال کسب‌وکار را از پنل متصل کن.";
  const statusLabel:Record<string,string>={open:"باز",pending:"در انتظار",closed:"بسته",resolved:"پاسخ‌داده‌شده"};
  return "💬 آخرین گفت‌وگوهای مشتریان\n\n"+result.rows.map((row:any,index:number)=>(index+1)+". "+row.customer_name+"\nوضعیت: "+(statusLabel[String(row.status)]||String(row.status))+" | خوانده‌نشده: "+Number(row.unread_count||0)+"\nآخرین پیام: "+String(row.text_body||"پیام غیرمتنی").slice(0,240)).join("\n\n");
}
async function showWorkspaceTeam(pool:Pool,workspaceId:string,userId:string) {
  if(!(await canManageWorkspace(pool,workspaceId,userId)))return "مشاهده اعضای تیم فقط برای مالک یا مدیر فضای کاری مجاز است.";
  const result=await pool.query(`SELECT member_name,role,joined_at FROM (
      SELECT COALESCE(NULLIF(u.name,''),NULLIF(u.email,''),'مالک فضای کاری') AS member_name,'owner'::text AS role,w.created_at AS joined_at
      FROM public.workspaces w LEFT JOIN public."user" u ON u.id=w.owner_user_id WHERE w.id=$1
      UNION ALL
      SELECT COALESCE(NULLIF(u.name,''),NULLIF(u.email,''),'عضو تیم') AS member_name,m.role,m.joined_at
      FROM public.workspace_members m LEFT JOIN public."user" u ON u.id=m.user_id
      WHERE m.workspace_id=$1 AND m.user_id<>(SELECT owner_user_id FROM public.workspaces WHERE id=$1)
    ) members ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END,joined_at LIMIT 30`,[workspaceId]);
  if(!result.rowCount)return "هنوز عضوی به‌جز مالک برای این فضای کاری ثبت نشده است.";
  const roleLabel:Record<string,string>={owner:"مالک",admin:"مدیر",manager:"سرپرست",operator:"اپراتور"};
  return "👥 اعضای تیم\n\n"+result.rows.map((row:any,index:number)=>(index+1)+". "+row.member_name+" — "+(roleLabel[String(row.role)]||String(row.role))).join("\n");
}
async function dailySummary(pool: Pool, workspaceId: string, profileType: string) {
  if (profileType === "shop") {
    const [orders, amounts] = await Promise.all([
      pool.query(`SELECT count(*)::int AS total,
        count(*) FILTER(WHERE status='new')::int AS pending,
        count(*) FILTER(WHERE status='confirmed')::int AS confirmed,
        count(*) FILTER(WHERE status IN ('processing','ready'))::int AS processing,
        count(*) FILTER(WHERE status='completed')::int AS completed,
        count(*) FILTER(WHERE status='cancelled')::int AS cancelled
        FROM public.business_orders WHERE workspace_id=$1 AND created_at>=date_trunc('day',now())`, [workspaceId]),
      pool.query(`SELECT currency,COALESCE(sum(total_amount) FILTER(WHERE status IN ('confirmed','processing','ready','completed')),0)::numeric AS amount
        FROM public.business_orders WHERE workspace_id=$1 AND created_at>=date_trunc('day',now())
        GROUP BY currency ORDER BY currency`, [workspaceId]),
    ]);
    const o = orders.rows[0] || {};
    const amountText = amounts.rows.length ? amounts.rows.map((row:any) => Number(row.amount).toLocaleString("fa-IR") + " " + row.currency).join("، ") : "۰";
    return `📊 گزارش فروش امروز

سفارش‌های ثبت‌شده: ${Number(o.total||0).toLocaleString("fa-IR")}
در انتظار تأیید: ${Number(o.pending||0).toLocaleString("fa-IR")}
تأییدشده: ${Number(o.confirmed||0).toLocaleString("fa-IR")}
در حال آماده‌سازی: ${Number(o.processing||0).toLocaleString("fa-IR")}
تکمیل‌شده: ${Number(o.completed||0).toLocaleString("fa-IR")}
لغوشده: ${Number(o.cancelled||0).toLocaleString("fa-IR")}

مجموع فروش سفارش‌های تأییدشده و تکمیل‌شده: ${amountText}`;
  }
  if (profileType === "beauty") {
    const [counts, upcoming] = await Promise.all([
      pool.query(`SELECT count(*)::int AS total,
        count(*) FILTER(WHERE status='requested')::int AS pending,
        count(*) FILTER(WHERE status='confirmed')::int AS confirmed,
        count(*) FILTER(WHERE status='completed')::int AS completed,
        count(*) FILTER(WHERE status='cancelled')::int AS cancelled
        FROM public.business_reservations WHERE workspace_id=$1 AND starts_at>=date_trunc('day',now())
          AND starts_at<date_trunc('day',now())+interval '1 day'`, [workspaceId]),
      pool.query(`SELECT customer_name,service_name,starts_at,status FROM public.business_reservations
        WHERE workspace_id=$1 AND starts_at>=now() AND status IN ('requested','confirmed')
        ORDER BY starts_at LIMIT 5`, [workspaceId]),
    ]);
    const r = counts.rows[0] || {};
    const next = upcoming.rows.length ? upcoming.rows.map((x:any) =>
      `• ${x.customer_name||"مشتری"} — ${x.service_name||"خدمت"} — ${new Date(x.starts_at).toLocaleString("fa-IR",{timeZone:"Asia/Tehran",dateStyle:"short",timeStyle:"short"})} (${x.status==="requested"?"در انتظار تأیید":"تأییدشده"})`
    ).join("\n") : "نوبت آینده‌ای ثبت نشده است.";
    return `📊 گزارش نوبت‌های امروز

کل نوبت‌های امروز: ${Number(r.total||0).toLocaleString("fa-IR")}
در انتظار تأیید: ${Number(r.pending||0).toLocaleString("fa-IR")}
تأییدشده: ${Number(r.confirmed||0).toLocaleString("fa-IR")}
انجام‌شده: ${Number(r.completed||0).toLocaleString("fa-IR")}
لغوشده: ${Number(r.cancelled||0).toLocaleString("fa-IR")}

نوبت‌های پیش‌رو:
${next}`;
  }
  const [orders, amounts, reservations] = await Promise.all([
    pool.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE status='new')::int AS pending FROM public.business_orders WHERE workspace_id=$1 AND created_at>=date_trunc('day',now())", [workspaceId]),
    pool.query("SELECT currency,COALESCE(sum(total_amount) FILTER(WHERE status<>'cancelled'),0)::numeric AS amount FROM public.business_orders WHERE workspace_id=$1 AND created_at>=date_trunc('day',now()) GROUP BY currency ORDER BY currency", [workspaceId]),
    pool.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE status='requested')::int AS pending,count(*) FILTER(WHERE status='confirmed')::int AS confirmed FROM public.business_reservations WHERE workspace_id=$1 AND starts_at>=date_trunc('day',now()) AND starts_at<date_trunc('day',now())+interval '1 day'", [workspaceId]),
  ]);
  const o = orders.rows[0] ?? { total: 0, pending: 0 }, r = reservations.rows[0];
  const amountText = amounts.rows.length ? amounts.rows.map((row: any) => Number(row.amount).toLocaleString("fa-IR") + " " + row.currency).join("، ") : "۰";
  return `📊 گزارش امروز\n\nسفارش‌های ثبت‌شده: ${Number(o.total).toLocaleString("fa-IR")}\nدر انتظار تأیید: ${Number(o.pending).toLocaleString("fa-IR")}\nمجموع مبالغ غیرلغوشده: ${amountText}\n\nنوبت‌های امروز: ${Number(r.total).toLocaleString("fa-IR")}\nدر انتظار تأیید: ${Number(r.pending).toLocaleString("fa-IR")}\nتأییدشده: ${Number(r.confirmed).toLocaleString("fa-IR")}`;
}

function channelCredentialKey(env: Env): Promise<CryptoKey> {
  const raw=env.CREDENTIALS_ENCRYPTION_KEY||env.BOT_TOKEN_ENCRYPTION_KEY;
  if(!raw)throw new Error("CREDENTIALS_ENCRYPTION_KEY is not configured");
  const bytes=/^[a-f0-9]{64}$/i.test(raw)?Uint8Array.from(raw.match(/../g)!.map(x=>parseInt(x,16))):Uint8Array.from(atob(raw),x=>x.charCodeAt(0));
  const keyBytes=bytes.length===32?bytes:new Uint8Array(createHash("sha256").update(raw,"utf8").digest());
  return crypto.subtle.importKey("raw",keyBytes,{name:"AES-GCM"},false,["decrypt"]);
}
async function decryptChannelCredentials(payload:string,env:Env):Promise<Record<string,string>>{
  const bytes=Uint8Array.from(Buffer.from(payload,"base64"));
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12)},await channelCredentialKey(env),bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}
async function sendToChannelTarget(channel:string,credential:Record<string,string>,target:string,message:string,externalAccountId?:string){
  if(channel==="telegram"||channel==="bale"){
    const base=channel==="telegram"?"https://api.telegram.org/bot":"https://tapi.bale.ai/bot";
    const response=await fetch(base+credential.token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:target,text:message})});
    const result=await response.json() as any;if(!response.ok||result.ok!==true)throw new Error(result.description||"Customer message failed");
  }else if(channel==="rubika"){
    const response=await fetch("https://botapi.rubika.ir/v3/"+encodeURIComponent(credential.token)+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:target,text:message})});
    const result=await response.json() as any;if(!response.ok||result.status!=="OK")throw new Error(result.status_det||"Customer message failed");
  }else if(channel==="instagram"){
    const response=await fetch("https://graph.facebook.com/v24.0/"+encodeURIComponent(credential.accountId||externalAccountId||"")+"/messages?access_token="+encodeURIComponent(credential.accessToken),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recipient:{id:target},message:{text:message}})});
    const result=await response.json() as any;if(!response.ok||!result.message_id)throw new Error(result.error?.message||"Customer message failed");
  }else throw new Error("unsupported channel "+channel);
}
export async function notifyReservationCustomer(pool:Pool,env:Env,workspaceId:string,reservationId:string,message:string){
  // Works for every source: dedicated bot conversation, central public bot
  // (public_bot_sessions + central token), then phone-matched contact.
  // The target lookup MUST go through the SECURITY DEFINER function
  // (migration 0052): under the panel user's RLS context the
  // public_bot_sessions row and usually the central_bot_integrations token
  // are invisible, so a plain join returned NULL chat/token and deposit
  // approve/reject messages silently never reached Telegram customers.
  const log=(via:string,ok:boolean,detail?:Record<string,unknown>)=>console.error("Reservation customer notification",JSON.stringify({workspaceId,reservationId,via,ok,...detail}));
  let row:any;
  try{row=(await pool.query("SELECT * FROM public.app_reservation_customer_notification_target($1,$2)",[workspaceId,reservationId])).rows[0];}
  catch(error){
    log("definer_lookup",false,{error:error instanceof Error?error.message:String(error)});
    try{row=(await pool.query("SELECT r.id,r.channel,r.source,r.external_customer_id,r.customer_phone,r.conversation_id,r.channel_account_id,s.external_chat_id AS central_chat_id,i.encrypted_token AS central_encrypted_token FROM public.business_reservations r LEFT JOIN public.public_bot_sessions s ON s.platform=r.channel AND s.external_user_id=r.external_customer_id LEFT JOIN public.central_bot_integrations i ON i.platform=r.channel AND i.status='active' WHERE r.id=$1 AND r.workspace_id=$2",[reservationId,workspaceId])).rows[0];}
    catch(fallbackError){log("lookup",false,{error:fallbackError instanceof Error?fallbackError.message:String(fallbackError)});return false}
  }
  if(!row){log("lookup",false,{error:"reservation not found or caller not authorized"});return false}
  const base={channel:row.channel,source:row.source,hasConversation:Boolean(row.conversation_id),hasCentralChat:Boolean(row.central_chat_id),hasCentralToken:Boolean(row.central_encrypted_token),hasExternalCustomer:Boolean(row.external_customer_id)};
  if(row.dedicated_credentials_ciphertext&&row.dedicated_target){
    try{await sendToChannelTarget(String(row.dedicated_channel||row.channel),await decryptChannelCredentials(String(row.dedicated_credentials_ciphertext),env),String(row.dedicated_target),message,row.dedicated_external_account_id||undefined);log("dedicated_bot",true,base);return true}
    catch(error){log("dedicated_bot",false,{...base,error:error instanceof Error?error.message:String(error)})}
  }else if(row.conversation_id){try{if(await notifyCustomerConversation(pool,env,workspaceId,String(row.conversation_id),message)){log("dedicated_bot",true,base);return true}log("dedicated_bot",false,{...base,error:"no target"})}catch(error){log("dedicated_bot",false,{...base,error:error instanceof Error?error.message:String(error)})}}
  if(row.central_encrypted_token&&(row.central_chat_id||row.external_customer_id)&&platforms.includes(row.channel)){
    try{await sendMessage(pool,row.channel,decryptToken(String(row.central_encrypted_token),env),String(row.central_chat_id||row.external_customer_id),message,publicBotKeyboard(),false,undefined,true);log("central_bot",true,base);return true}
    catch(error){log("central_bot",false,{...base,error:error instanceof Error?error.message:String(error)})}
  }else log("central_bot",false,{...base,error:"no central session/token for channel "+row.channel});
  if(row.customer_phone){try{if(await notifyCustomerByPhone(pool,env,workspaceId,String(row.customer_phone),message)){log("phone",true,base);return true}log("phone",false,{...base,error:"no matching contact"})}catch(error){log("phone",false,{...base,error:error instanceof Error?error.message:String(error)})}}
  log("none",false,{...base,error:"all routes failed"});return false;
}
export async function sendCustomerStatus(pool:Pool,env:Env,workspaceId:string,kind:"order"|"reservation",id:string,status:string){
  if(kind==="reservation"){
    const row=(await pool.query("SELECT customer_name,service_name,starts_at FROM public.business_reservations WHERE id=$1 AND workspace_id=$2",[id,workspaceId])).rows[0];
    if(!row)return false;
    const label=status==="confirmed"?"تأیید شد ✅":status==="cancelled"?"لغو شد ❌":status==="completed"?"انجام شد":status;
    const when=new Intl.DateTimeFormat("fa-IR",{dateStyle:"full",timeStyle:"short",timeZone:"Asia/Tehran"}).format(new Date(row.starts_at));
    return notifyReservationCustomer(pool,env,workspaceId,id,"سلام "+(row.customer_name||"")+" 🌷\nوضعیت نوبت شما: "+label+"\nخدمت: "+row.service_name+"\nزمان: "+when+(status==="confirmed"?"\nمنتظر دیدارت هستیم.":""));
  }
  const row=(await pool.query("SELECT o.order_number,o.customer_name,o.channel,c.external_conversation_id,a.credentials_ciphertext,a.external_account_id FROM public.business_orders o JOIN public.channel_conversations c ON c.id=o.conversation_id JOIN public.channel_accounts a ON a.id=c.channel_account_id WHERE o.id=$1 AND o.workspace_id=$2 AND a.status='active'",[id,workspaceId])).rows[0];
  if(!row||!(row.external_conversation_id))return false;
  const labels:Record<string,string>={confirmed:"تأیید شد",cancelled:"لغو شد",processing:"وارد مرحله آماده‌سازی شد",ready:"آماده تحویل است",completed:"تکمیل شد"};
  const message="سلام "+(row.customer_name||"")+" 🌷\nوضعیت سفارش شما: "+(labels[status]||status)+"\nشماره سفارش: "+row.order_number;
  const credential=await decryptChannelCredentials(String(row.credentials_ciphertext),env),channel=String(row.channel);
  if(channel==="telegram"||channel==="bale"){const base=channel==="telegram"?"https://api.telegram.org/bot":"https://tapi.bale.ai/bot";const response=await fetch(base+credential.token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:row.external_conversation_id,text:message})});const result=await response.json() as any;if(!response.ok||result.ok!==true)throw new Error(result.description||"ارسال پیام مشتری ناموفق بود.");}
  else if(channel==="rubika"){const response=await fetch("https://botapi.rubika.ir/v3/"+encodeURIComponent(credential.token)+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:row.external_conversation_id,text:message})});const result=await response.json() as any;if(!response.ok||result.status!=="OK")throw new Error(result.status_det||"ارسال پیام روبیکا ناموفق بود.");}
  else if(channel==="instagram"){const response=await fetch("https://graph.facebook.com/v24.0/"+encodeURIComponent(credential.accountId||row.external_account_id)+"/messages?access_token="+encodeURIComponent(credential.accessToken),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recipient:{id:row.external_conversation_id},message:{text:message}})});const result=await response.json() as any;if(!response.ok||!result.message_id)throw new Error(result.error?.message||"ارسال پیام اینستاگرام ناموفق بود.");}
  return true;
}
export async function notifyCustomerConversation(pool:Pool,env:Env,workspaceId:string,conversationId:string,message:string){
  const row=(await pool.query(`SELECT c.channel,COALESCE(cc.external_conversation_id,c.external_customer_id) AS target,a.credentials_ciphertext,a.external_account_id
    FROM public.channel_conversations cc
    JOIN public.channel_accounts a ON a.id=cc.channel_account_id AND a.status='active'
    JOIN public.channel_contacts c ON c.id=cc.contact_id
    WHERE cc.id=$1 AND cc.workspace_id=$2 LIMIT 1`,[conversationId,workspaceId])).rows[0];
  if(!row)return false;
  const credential=await decryptChannelCredentials(String(row.credentials_ciphertext),env),channel=String(row.channel),target=String(row.target||"");
  if(!target)return false;
  if(channel==="telegram"||channel==="bale"){
    const base=channel==="telegram"?"https://api.telegram.org/bot":"https://tapi.bale.ai/bot";
    const response=await fetch(base+credential.token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:target,text:message})});
    const result=await response.json() as any;if(!response.ok||result.ok!==true)throw new Error(result.description||"Customer message failed");
  }else if(channel==="rubika"){
    const response=await fetch("https://botapi.rubika.ir/v3/"+encodeURIComponent(credential.token)+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:target,text:message})});
    const result=await response.json() as any;if(!response.ok||result.status!=="OK")throw new Error(result.status_det||"Customer message failed");
  }else if(channel==="instagram"){
    const response=await fetch("https://graph.facebook.com/v24.0/"+encodeURIComponent(credential.accountId||row.external_account_id)+"/messages?access_token="+encodeURIComponent(credential.accessToken),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recipient:{id:target},message:{text:message}})});
    const result=await response.json() as any;if(!response.ok||!result.message_id)throw new Error(result.error?.message||"Customer message failed");
  }
  return true;
}
export async function notifyCustomerByPhone(pool:Pool,env:Env,workspaceId:string,phone:string,message:string){
  const digits=phone.replace(/\D/g,"");
  if(digits.length<7)return false;
  const matches=await pool.query(`SELECT c.channel,c.external_customer_id,COALESCE(conv.external_conversation_id,c.external_customer_id) AS target,a.credentials_ciphertext,a.external_account_id
    FROM public.channel_contacts c
    JOIN public.channel_accounts a ON a.workspace_id=c.workspace_id AND a.channel=c.channel AND a.status='active'
    LEFT JOIN LATERAL(SELECT external_conversation_id FROM public.channel_conversations WHERE contact_id=c.id AND channel_account_id=a.id ORDER BY last_message_at DESC NULLS LAST LIMIT 1)conv ON true
    WHERE c.workspace_id=$1 AND regexp_replace(COALESCE(c.metadata->>'phone',c.metadata->>'phone_number',c.metadata->>'shared_phone',''),'\\D','','g')=$2
    ORDER BY c.last_seen_at DESC LIMIT 3`,[workspaceId,digits]);
  for(const row of matches.rows){
    try{
      const credential=await decryptChannelCredentials(String(row.credentials_ciphertext),env),channel=String(row.channel),target=String(row.target||"");
      if(!target)continue;
      if(channel==="telegram"||channel==="bale"){
        const base=channel==="telegram"?"https://api.telegram.org/bot":"https://tapi.bale.ai/bot";
        const response=await fetch(base+credential.token+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:target,text:message})});
        const result=await response.json() as any;if(!response.ok||result.ok!==true)throw new Error(result.description||"Customer message failed");
      }else if(channel==="rubika"){
        const response=await fetch("https://botapi.rubika.ir/v3/"+encodeURIComponent(credential.token)+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:target,text:message})});
        const result=await response.json() as any;if(!response.ok||result.status!=="OK")throw new Error(result.status_det||"Customer message failed");
      }else if(channel==="instagram"){
        const response=await fetch("https://graph.facebook.com/v24.0/"+encodeURIComponent(credential.accountId||row.external_account_id)+"/messages?access_token="+encodeURIComponent(credential.accessToken),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recipient:{id:target},message:{text:message}})});
        const result=await response.json() as any;if(!response.ok||!result.message_id)throw new Error(result.error?.message||"Customer message failed");
      }
      return true;
    }catch(error){console.error("Storefront customer notification failed",error instanceof Error?error.message:String(error))}
  }
  return false;
}
export async function notifyManagementWorkspace(pool:Pool,env:Env,workspaceId:string,message:string,keyboardRows?:{text:string}[][]){
  try{
    // SECURITY DEFINER lookup (migration 0049): under a customer/public RLS
    // context the owner's management_channel_accounts row is invisible, so a
    // plain join returned zero recipients and owners never got notified.
    let recipients;
    try{
      recipients=await pool.query("SELECT platform,external_chat_id,encrypted_token FROM public.app_management_notification_recipients($1)",[workspaceId]);
    }catch(error){
      console.error("Management recipient definer lookup failed, falling back",error instanceof Error?error.message:String(error));
      recipients=await pool.query("SELECT DISTINCT m.platform,m.external_chat_id,i.encrypted_token FROM public.workspaces w JOIN (SELECT w.owner_user_id AS user_id FROM public.workspaces w WHERE w.id=$1 UNION SELECT wm.user_id FROM public.workspace_members wm WHERE wm.workspace_id=$1 AND wm.role IN ('owner','admin','manager')) users ON true JOIN public.management_channel_accounts m ON m.user_id=users.user_id JOIN public.central_bot_integrations i ON i.platform=m.platform AND i.status='active' WHERE w.id=$1",[workspaceId]);
    }
    if(!recipients.rowCount)console.error("Management notification: no linked management account for workspace",workspaceId);
    let sent=0;
    for(const recipient of recipients.rows){
      try{
        const platform=recipient.platform as Platform;
        const token=decryptToken(String(recipient.encrypted_token),env),chatId=String(recipient.external_chat_id);
        if(platform==="rubika"&&keyboardRows&&keyboardRows.length){
          const idFor=(label:string)=>{const m=label.match(/^(تایید|تأیید) نوبت ([0-9a-f-]{36})$/i);if(m)return "mgmt_confirm_"+m[2];const c=label.match(/^لغو نوبت ([0-9a-f-]{36})$/i);if(c)return "mgmt_cancel_"+c[1];if(label.includes("نوبت‌های در انتظار"))return "mgmt_pending";return rubikaButtonId(label)};
          const short=(label:string)=>label.replace(/ [0-9a-f-]{36}$/i,"");
          await callBot(platform,token,"sendMessage",{chat_id:chatId,text:message,inline_keypad:rubikaInlineKeypad(compactKeypadRows(keyboardRows.flatMap(r=>r.map(x=>x.text))).map(row=>row.map(label=>({id:idFor(label),type:"Simple",button_text:short(label)}))))});
        }else{
          await sendMessage(pool,platform,token,chatId,message,keyboardRows&&keyboardRows.length?keyboardRows:keyboard,false,undefined,true);
        }
        sent++;
      }
      catch(error){console.error("Central management notification failed",recipient.platform,error instanceof Error?error.message:String(error));}
    }
    return sent;
  }catch(error){console.error("Central management recipient lookup failed",error instanceof Error?error.message:String(error));return 0;}
}

async function managementWorkspaceFeatureEnabled(pool:Pool,workspaceId:string,feature:string){
  const result=await pool.query(
    "SELECT p.features FROM public.workspace_subscriptions s JOIN public.license_plans p ON p.id=s.plan_id WHERE s.workspace_id=$1 AND s.status IN ('trialing','active') AND (s.current_period_starts_at IS NULL OR s.current_period_starts_at<=now()) AND (s.current_period_ends_at IS NULL OR s.current_period_ends_at>now()) ORDER BY s.created_at DESC LIMIT 1",
    [workspaceId],
  );
  return Boolean(result.rowCount&&result.rows[0].features?.[feature]===true);
}
// Plan entitlement 'reservations_monthly' for the booking guard (migration
// 0055), mirroring workspaceEntitlements/configuredEntitlementLimit in
// worker/index.ts: only an enabled entitlement with a non-null quantity_limit
// caps bookings; anything else (tester plan, no row, lookup failure) is
// unlimited. The phone-block half of the guard applies regardless.
async function workspaceMonthlyReservationLimit(client:any,workspaceId:string):Promise<number|null>{
  // Savepoint: a failed lookup inside the booking transaction would
  // otherwise abort it (25P02 on every later statement).
  await client.query("SAVEPOINT monthly_limit_lookup");
  try{
    const result=await client.query(
      "SELECT e.quantity_limit FROM public.workspace_subscriptions s JOIN public.plan_entitlements e ON e.plan_id=s.plan_id AND e.entitlement_key='reservations_monthly' AND e.enabled=true AND e.quantity_limit IS NOT NULL WHERE s.workspace_id=$1 AND s.status IN ('trialing','active') AND (s.current_period_starts_at IS NULL OR s.current_period_starts_at<=now()) AND (s.current_period_ends_at IS NULL OR s.current_period_ends_at>now()) ORDER BY s.created_at DESC LIMIT 1",
      [workspaceId],
    );
    await client.query("RELEASE SAVEPOINT monthly_limit_lookup");
    const value=Number(result.rows[0]?.quantity_limit);
    return result.rowCount&&Number.isFinite(value)&&value>=0?Math.floor(value):null;
  }catch(error){
    try{await client.query("ROLLBACK TO SAVEPOINT monthly_limit_lookup");await client.query("RELEASE SAVEPOINT monthly_limit_lookup");}catch{}
    console.error("Monthly reservation limit lookup failed, treating as unlimited",JSON.stringify({workspaceId,code:String((error as any)?.code||""),message:String((error as any)?.message||error).slice(0,300)}));
    return null;
  }
}
async function canManageWorkspace(pool:Pool,workspaceId:string,userId:string) {
  const result=await pool.query(`SELECT EXISTS(SELECT 1 FROM public.workspaces w WHERE w.id=$1 AND w.owner_user_id=$2)
    OR EXISTS(SELECT 1 FROM public.workspace_members m WHERE m.workspace_id=$1 AND m.user_id=$2 AND m.role IN ('owner','admin')) AS allowed`,[workspaceId,userId]);
  return result.rows[0]?.allowed===true;
}
async function handleCommand(pool: Pool, workspaceId: string, userId:string, text: string, profileType: string, env:Env) {
  const normalized = normalizeText(text);
  if (/^(?:\/start|شروع|منو|منوی اصلی|🏠 منوی اصلی)$/.test(normalized)) {
    const options = profileType === "shop" ? ["📦 سفارش‌های جدید","📊 گزارش فروش امروز","ℹ️ راهنما"] :
      profileType === "beauty" ? ["📅 نوبت‌های در انتظار","📊 گزارش نوبت‌های امروز","ℹ️ راهنما"] :
      ["📦 سفارش‌های جدید","📅 نوبت‌های در انتظار","📊 گزارش امروز","ℹ️ راهنما"];
    return "ربات مدیریت کسب‌وکار فعال است.\nاز دکمه‌های زیر استفاده کن:\n" + options.join("\n");
  }
  const profileMatch=normalized.match(/^(?:نوع کسب(?:‌|\s)?و(?:‌|\s)?کار|پروفایل کسب(?:‌|\s)?و(?:‌|\s)?کار)\s+(.+)$/);
  if(profileMatch){
    if(!(await canManageWorkspace(pool,workspaceId,userId)))return "برای تغییر نوع کسب‌وکار، دسترسی مدیر یا مالک فضای کاری لازم است.";
    const labels:Record<string,string>={"فروشگاه":"shop","shop":"shop","سالن زیبایی":"beauty","زیبایی":"beauty","beauty":"beauty","کلینیک":"clinic","clinic":"clinic","رستوران":"restaurant","restaurant":"restaurant","بیمه":"insurance","insurance":"insurance","املاک":"realestate","realestate":"realestate","آموزش":"education","education":"education","عمومی":"general","general":"general"};
    const next=labels[profileMatch[1].trim()];
    if(!next)return "نوع کسب‌وکار شناخته نشد. گزینه‌ها: فروشگاه، سالن زیبایی، کلینیک، رستوران، بیمه، املاک، آموزش، عمومی.";
    await workspaceBotData(pool,workspaceId,userId);
    await pool.query("UPDATE public.business_profiles SET is_active=false,updated_at=now() WHERE workspace_id=$1 AND is_active=true AND profile_type<>$2",[workspaceId,next]);
    await pool.query("INSERT INTO public.business_profiles(workspace_id,profile_type,is_active) VALUES($1,$2,true) ON CONFLICT(workspace_id,profile_type) DO UPDATE SET is_active=true,updated_at=now()",[workspaceId,next]);
    await pool.query("UPDATE public.bots SET template_key=$2,updated_at=now() WHERE workspace_id=$1",[workspaceId,next]);
    return "نوع کسب‌وکار به‌روزرسانی شد. منوی ربات بر اساس همین نوع تنظیم می‌شود.";
  }
  const renameMatch=normalized.match(/^نام کسب(?:‌|\s)?و(?:‌|\s)?کار\s+(.+)$/);
  if(renameMatch){
    if(!(await canManageWorkspace(pool,workspaceId,userId)))return "برای تغییر نام کسب‌وکار، دسترسی مدیر یا مالک فضای کاری لازم است.";
    const name=renameMatch[1].trim().slice(0,120);
    if(name.length<2)return "نام کسب‌وکار باید حداقل دو نویسه باشد.";
    await pool.query("UPDATE public.workspaces SET name=$2,updated_at=now() WHERE id=$1",[workspaceId,name]);
    await pool.query("UPDATE public.business_profiles SET display_name=$2,updated_at=now() WHERE workspace_id=$1 AND is_active=true",[workspaceId,name]);
    const bot=await workspaceBotData(pool,workspaceId,userId);
    if(bot){bot.data.businessInfo={...(bot.data.businessInfo||{}),name};await saveWorkspaceBotData(pool,workspaceId,bot.botId,bot.data);await pool.query("UPDATE public.bots SET business_name=$2,display_name=$2 WHERE id=$1",[bot.botId,name]);}
    return "نام کسب‌وکار ذخیره شد.";
  }
  if (/^(?:راهنما|کمک|\/help|ℹ️ راهنما)$/.test(normalized)) {
    return profileType === "shop"
      ? "راهنمای ربات فروشگاه\n\n• سفارش‌های جدید: مشاهده سفارش‌ها و تأیید یا لغو هر سفارش\n• گزارش فروش امروز: تعداد سفارش‌ها، وضعیت پردازش و مجموع فروش\n• منوی اصلی: بازگشت به گزینه‌های اصلی\n• فهرست کالاها: مشاهده محصولات و خدمات\n• افزودن محصول نام یا افزودن خدمت نام: ثبت مورد جدید\n• دانش کسب‌وکار: مشاهده اطلاعات هوشمند\n• ثبت دانش عنوان | متن: افزودن اطلاعات به دانش هوشمند\n• پاسخ هوشمند: مشاهده وضعیت و فعال‌سازی/غیرفعال‌سازی پاسخ‌گویی هوشمند\n• اطلاعات کسب‌وکار: مشاهده مشخصات ثبت‌شده\n• صندوق پیام: مشاهده آخرین گفت‌وگوهای مشتریان\n• اعضای تیم: مشاهده نقش اعضای فضای کاری (مالک/مدیر)\n• معرفی کسب‌وکار متن، تلفن کسب‌وکار شماره، آدرس کسب‌وکار نشانی، وب‌سایت کسب‌وکار آدرس یا اینستاگرام کسب‌وکار شناسه: ویرایش اطلاعات پایه\n• فضاهای کاری: انتخاب فضای کاری دیگر\n• نوع کسب‌وکار فروشگاه: تنظیم منوی متناسب با کسب‌وکار\n• نام کسب‌وکار نام: تغییر نام نمایشی\n\nبرای تأیید یا لغو، از دکمه کنار هر سفارش استفاده کن."
      : profileType === "beauty"
        ? "راهنمای ربات سالن زیبایی\n\n• نوبت‌های در انتظار: مشاهده درخواست‌ها و بررسی آن‌ها\n• گزارش نوبت‌های امروز: آمار نوبت‌ها و فهرست نوبت‌های پیش‌رو\n• منوی اصلی: بازگشت به گزینه‌های اصلی\n• فهرست کالاها: مشاهده محصولات و خدمات\n• افزودن محصول نام یا افزودن خدمت نام: ثبت مورد جدید\n• دانش کسب‌وکار: مشاهده اطلاعات هوشمند\n• ثبت دانش عنوان | متن: افزودن اطلاعات به دانش هوشمند\n• پاسخ هوشمند: مشاهده وضعیت و فعال‌سازی/غیرفعال‌سازی پاسخ‌گویی هوشمند\n• اطلاعات کسب‌وکار: مشاهده مشخصات ثبت‌شده\n• صندوق پیام: مشاهده آخرین گفت‌وگوهای مشتریان\n• اعضای تیم: مشاهده نقش اعضای فضای کاری (مالک/مدیر)\n• معرفی کسب‌وکار متن، تلفن کسب‌وکار شماره، آدرس کسب‌وکار نشانی، وب‌سایت کسب‌وکار آدرس یا اینستاگرام کسب‌وکار شناسه: ویرایش اطلاعات پایه\n• فضاهای کاری: انتخاب فضای کاری دیگر\n• نوع کسب‌وکار سالن زیبایی: تنظیم منوی متناسب با کسب‌وکار\n• نام کسب‌وکار نام: تغییر نام نمایشی\n\nبرای تأیید یا لغو نوبت، دستور نمایش‌داده‌شده کنار هر نوبت را ارسال کن."
        : "راهنمای ربات مدیریت\n\n• سفارش‌های جدید: مشاهده، تأیید یا لغو سفارش‌ها\n• نوبت‌های در انتظار: بررسی درخواست‌های رزرو\n• گزارش امروز: خلاصه سفارش‌ها و نوبت‌ها\n• منوی اصلی: بازگشت به گزینه‌های اصلی\n• فهرست کالاها: مشاهده محصولات و خدمات\n• افزودن محصول نام یا افزودن خدمت نام: ثبت مورد جدید\n• دانش کسب‌وکار: مشاهده اطلاعات هوشمند\n• ثبت دانش عنوان | متن: افزودن اطلاعات به دانش هوشمند\n• پاسخ هوشمند: مشاهده وضعیت و فعال‌سازی/غیرفعال‌سازی پاسخ‌گویی هوشمند\n• اطلاعات کسب‌وکار: مشاهده مشخصات ثبت‌شده\n• صندوق پیام: مشاهده آخرین گفت‌وگوهای مشتریان\n• اعضای تیم: مشاهده نقش اعضای فضای کاری (مالک/مدیر)\n• معرفی کسب‌وکار متن، تلفن کسب‌وکار شماره، آدرس کسب‌وکار نشانی، وب‌سایت کسب‌وکار آدرس یا اینستاگرام کسب‌وکار شناسه: ویرایش اطلاعات پایه\n• فضاهای کاری: انتخاب فضای کاری دیگر\n• نوع کسب‌وکار عمومی: تنظیم نوع کسب‌وکار\n• نام کسب‌وکار نام: تغییر نام نمایشی";
  }
  if (/^(?:💬\s*)?(?:صندوق پیام|گفت‌وگوها|گفتگوها)$/.test(normalized)) return showInbox(pool,workspaceId);
  if (/^(?:👥\s*)?(?:اعضای تیم|تیم)$/.test(normalized)) return showWorkspaceTeam(pool,workspaceId,userId);
  if (/^(?:🏢\s*)?اطلاعات کسب‌وکار$/.test(normalized)) {
    const bot=await workspaceBotData(pool,workspaceId,userId);
    const info=bot?.data.businessInfo||{};
    return "🏢 اطلاعات کسب‌وکار\n\nنام: "+String(info.name||"ثبت نشده")+"\nمعرفی: "+String(info.intro||"ثبت نشده")+"\nتلفن: "+String(info.phone||"ثبت نشده")+"\nواتساپ: "+String(info.whatsapp||"ثبت نشده")+"\nنشانی: "+String(info.address||"ثبت نشده")+"\nوب‌سایت: "+String(info.website||"ثبت نشده")+"\nاینستاگرام: "+String(info.instagram||"ثبت نشده")+"\n\nبرای ویرایش، دستورهای راهنما را ببین.";
  }
  const businessFieldMatch=text.match(/^(معرفی کسب‌وکار|تلفن کسب‌وکار|واتساپ کسب‌وکار|آدرس کسب‌وکار|نشانی کسب‌وکار|وب‌سایت کسب‌وکار|وب سایت کسب‌وکار|اینستاگرام کسب‌وکار)\s+([\s\S]+)$/);
  if(businessFieldMatch){
    if(!(await canManageWorkspace(pool,workspaceId,userId)))return "برای ویرایش اطلاعات کسب‌وکار، دسترسی مدیر یا مالک لازم است.";
    const fieldMap:Record<string,{key:string;max:number}>={"معرفی کسب‌وکار":{key:"intro",max:2000},"تلفن کسب‌وکار":{key:"phone",max:80},"واتساپ کسب‌وکار":{key:"whatsapp",max:80},"آدرس کسب‌وکار":{key:"address",max:500},"نشانی کسب‌وکار":{key:"address",max:500},"وب‌سایت کسب‌وکار":{key:"website",max:300},"وب سایت کسب‌وکار":{key:"website",max:300},"اینستاگرام کسب‌وکار":{key:"instagram",max:120}};
    const field=fieldMap[businessFieldMatch[1]];
    const value=businessFieldMatch[2].trim().slice(0,field.max);
    if(!value)return "مقدار اطلاعات کسب‌وکار نمی‌تواند خالی باشد.";
    const bot=await workspaceBotData(pool,workspaceId,userId);
    if(!bot)return "دستیار داخلی این فضای کاری آماده نیست.";
    bot.data.businessInfo={...(bot.data.businessInfo||{}),[field.key]:value};
    await saveWorkspaceBotData(pool,workspaceId,bot.botId,bot.data);
    return "اطلاعات «"+businessFieldMatch[1]+"» ذخیره شد و در پاسخ‌گویی هوشمند استفاده می‌شود.";
  }
  if (/^(?:📚\s*)?(?:فهرست کالاها|کاتالوگ|کالاها و خدمات)$/.test(normalized)) return showCatalog(pool,workspaceId,userId);
  if (/^(?:🤖\s*)?(?:پاسخ هوشمند|وضعیت پاسخ هوشمند)$/.test(normalized)) {
    const settings=await pool.query("SELECT enabled,model FROM public.workspace_ai_settings WHERE workspace_id=$1",[workspaceId]);
    const bot=await workspaceBotData(pool,workspaceId,userId);
    const count=(Array.isArray(bot?.data.knowledgeItems)?bot.data.knowledgeItems:[]).filter((item:any)=>item?.enabled!==false&&item?.title&&item?.content).length;
    return "وضعیت پاسخ‌گویی هوشمند: "+(settings.rows[0]?.enabled?"فعال":"غیرفعال")+"\nمدل: "+String(settings.rows[0]?.model||"پیش‌فرض")+"\nمدخل‌های دانش فعال: "+count+"\n\nبرای روشن‌کردن: فعال‌سازی پاسخ هوشمند\nبرای خاموش‌کردن: غیرفعال‌سازی پاسخ هوشمند";
  }
  if (/^(?:فعال‌سازی|فعال سازی|روشن کردن) پاسخ هوشمند$/.test(normalized)) {
    if(!(await canManageWorkspace(pool,workspaceId,userId)))return "برای تغییر تنظیمات هوشمند، دسترسی مدیر یا مالک لازم است.";
    if(!(await managementWorkspaceFeatureEnabled(pool,workspaceId,"aiReplies")))return "پاسخ‌گویی هوشمند در پلن فعلی این فضای کاری فعال نیست.";
    await pool.query("INSERT INTO public.workspace_ai_settings(workspace_id,enabled,updated_by) VALUES($1,true,$2) ON CONFLICT(workspace_id) DO UPDATE SET enabled=true,updated_by=EXCLUDED.updated_by,updated_at=now()",[workspaceId,userId]);
    return "پاسخ‌گویی هوشمند فعال شد. اطلاعات ثبت‌شده در دانش کسب‌وکار برای پاسخ‌ها استفاده می‌شود.";
  }
  if (/^(?:غیرفعال‌سازی|غیرفعال سازی|خاموش کردن) پاسخ هوشمند$/.test(normalized)) {
    if(!(await canManageWorkspace(pool,workspaceId,userId)))return "برای تغییر تنظیمات هوشمند، دسترسی مدیر یا مالک لازم است.";
    await pool.query("INSERT INTO public.workspace_ai_settings(workspace_id,enabled,updated_by) VALUES($1,false,$2) ON CONFLICT(workspace_id) DO UPDATE SET enabled=false,updated_by=EXCLUDED.updated_by,updated_at=now()",[workspaceId,userId]);
    return "پاسخ‌گویی هوشمند غیرفعال شد.";
  }
  if (/^(?:📘\s*)?(?:دانش کسب‌وکار|اطلاعات هوشمند)$/.test(normalized)) return showKnowledge(pool,workspaceId,userId);
  const itemMatch=normalized.match(/^(افزودن محصول|محصول جدید|افزودن خدمت|خدمت جدید)\s+(.+)$/);
  if(itemMatch){
    if(!(await canManageWorkspace(pool,workspaceId,userId)))return "برای افزودن کالا یا خدمت، دسترسی مدیر یا مالک فضای کاری لازم است.";
    const itemType=itemMatch[1].includes("محصول")?"product":"service";
    const parts=itemMatch[2].split("|");
    const name=parts[0].trim().slice(0,120);
    const price=String(parts[1]||"").replace(/[۰-۹٠-٩]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)>=0?"۰۱۲۳۴۵۶۷۸۹".indexOf(d):"٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^0-9]/g,"").slice(0,14);
    if(name.length<2)return "نام کالا یا خدمت باید حداقل دو نویسه باشد.";
    const bot=await workspaceBotData(pool,workspaceId,userId);
    if(!bot)return "ابتدا دستیار داخلی این فضای کاری را راه‌اندازی کن.";
    const items=Array.isArray(bot.data.catalogItems)?bot.data.catalogItems:[];
    if(items.length>=200)return "سهمیه ۲۰۰ قلم کالا و خدمت تکمیل شده است.";
    const id="mgmt-"+randomBytes(8).toString("hex");
    items.push({id,type:itemType,name,description:"",price,priceUnit:"تومان",available:true,duration:itemType==="service"?"30":"",capacity:"1",category:"",categoryId:"",subcategory:"",image:"",colors:[],resourceIds:[]});
    bot.data.catalogItems=items;
    await saveWorkspaceBotData(pool,workspaceId,bot.botId,bot.data);
    return (itemType==="product"?"محصول":"خدمت")+" «"+name+"» به کاتالوگ اصلی کسب‌وکار اضافه شد."+(price?" قیمت: "+Number(price).toLocaleString("fa-IR")+" تومان.":" برای ثبت قیمت، مورد را با «افزودن محصول نام | قیمت» دوباره اضافه نکن؛ قیمت را از پنل کاتالوگ ویرایش کن.")+" برای مشاهده، «کاتالوگ» را بفرست.";
  }
  const knowledgeMatch=text.match(/^ثبت دانش\s+([^|]{1,180})\s*\|\s*([\s\S]{1,5000})$/i);
  if(knowledgeMatch){
    if(!(await canManageWorkspace(pool,workspaceId,userId)))return "برای ویرایش دانش کسب‌وکار، دسترسی مدیر یا مالک فضای کاری لازم است.";
    const title=knowledgeMatch[1].trim(),content=knowledgeMatch[2].trim();
    if(!title||!content)return "عنوان و متن دانش را کامل وارد کن.";
    const bot=await workspaceBotData(pool,workspaceId,userId);
    if(!bot)return "ابتدا دستیار داخلی این فضای کاری را راه‌اندازی کن.";
    const items=Array.isArray(bot.data.knowledgeItems)?bot.data.knowledgeItems:[];
    if(items.length>=200)return "سهمیه ۲۰۰ مدخل دانش تکمیل شده است.";
    const id="mgmt-"+randomBytes(8).toString("hex");
    items.push({id,title,content,category:"faq",sourceLabel:"ثبت‌شده در ربات مدیریت",updatedAt:new Date().toISOString(),enabled:true});
    bot.data.knowledgeItems=items;
    await saveWorkspaceBotData(pool,workspaceId,bot.botId,bot.data);
    await pool.query("INSERT INTO public.workspace_knowledge_documents(workspace_id,document_type,title,content,status,created_by,updated_by) VALUES($1,'general',$2,$3,'active',$4,$4) ON CONFLICT DO NOTHING",[workspaceId,title,content,userId]);
    return "اطلاعات «"+title+"» به دانش کسب‌وکار اضافه و فعال شد.";
  }
  if (/^(?:📦\s*)?سفارش(?:‌|\s*)های جدید$/.test(normalized)) return showOrders(pool, workspaceId, profileType);
  if (/^(?:📅\s*)?نوبت(?:‌|\s*)های در انتظار$/.test(normalized)) return showReservations(pool, workspaceId);
  if (/^(?:📊\s*)?(?:گزارش امروز|گزارش فروش امروز|گزارش نوبت‌های امروز|گزارش نوبت های امروز)$/.test(normalized)) return dailySummary(pool, workspaceId, profileType);
  const orderMatch = normalized.match(/^(تایید|تأیید|لغو|شروع آماده(?:‌| )سازی|آماده تحویل|تکمیل) سفارش\s+(.+)$/);
  if (orderMatch) {
    if(!(await managementWorkspaceFeatureEnabled(pool,workspaceId,"orders")))return "مدیریت سفارش‌ها در پلن فعلی این فضای کاری فعال نیست.";
    const action=orderMatch[1],orderNumber=orderMatch[2].trim();
    const transition:Record<string,{status:string;allowed:string[];label:string}>={
      "تایید":{status:"confirmed",allowed:["new"],label:"تأیید شد"},
      "تأیید":{status:"confirmed",allowed:["new"],label:"تأیید شد"},
      "لغو":{status:"cancelled",allowed:["new","confirmed","processing","ready"],label:"لغو شد"},
      "شروع آماده سازی":{status:"processing",allowed:["confirmed"],label:"وارد مرحله آماده‌سازی شد"},
      "شروع آماده‌سازی":{status:"processing",allowed:["confirmed"],label:"وارد مرحله آماده‌سازی شد"},
      "آماده تحویل":{status:"ready",allowed:["processing"],label:"آماده تحویل شد"},
      "تکمیل":{status:"completed",allowed:["ready"],label:"تکمیل شد"},
    };
    const next=transition[action];
    const updated = await pool.query("UPDATE public.business_orders SET status=$3,updated_at=now() WHERE workspace_id=$1 AND upper(order_number)=upper($2) AND status=ANY($4::text[]) RETURNING id,order_number", [workspaceId, orderNumber, next.status, next.allowed]);
    if(updated.rowCount&&["confirmed","cancelled","processing","ready","completed"].includes(next.status)){try{await sendCustomerStatus(pool,env,workspaceId,"order",String(updated.rows[0].id),next.status);}catch(error){console.error("Order customer notification failed",error instanceof Error?error.message:String(error));}}
    return updated.rowCount ? `سفارش ${updated.rows[0].order_number} ${next.label}.` : "سفارش پیدا نشد یا مرحله قبلی آن با این اقدام سازگار نیست.";
  }
  const reservationMatch = normalized.match(/^(تایید|تأیید|لغو) نوبت\s+([0-9a-f-]{36})$/i);
  if (reservationMatch) {
    const status = reservationMatch[1] === "لغو" ? "cancelled" : "confirmed";
    // Confirm must not bypass an unpaid/unreviewed deposit (same rule as the
    // panel PUT); cancellation stays allowed regardless of deposit state.
    const updated = await pool.query("UPDATE public.business_reservations SET status=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2::uuid AND status='requested' AND ($3='cancelled' OR deposit_status IN ('not_required','approved')) RETURNING id,service_name", [workspaceId, reservationMatch[2], status]);
    if(!updated.rowCount&&status==="confirmed"){
      const existing=await pool.query("SELECT deposit_status FROM public.business_reservations WHERE workspace_id=$1 AND id=$2::uuid AND status='requested'",[workspaceId,reservationMatch[2]]);
      if(existing.rowCount)return "این نوبت هنوز قابل تأیید نیست؛ وضعیت بیعانه: "+(DEPOSIT_STATUS_LABELS[String(existing.rows[0].deposit_status)]||String(existing.rows[0].deposit_status))+". ابتدا رسید بیعانه را از بخش نوبت‌های پنل بررسی کن، بعد دوباره «تایید نوبت» را بفرست.";
    }
    let notificationSent=false;
    if(updated.rowCount){try{notificationSent=await sendCustomerStatus(pool,env,workspaceId,"reservation",String(updated.rows[0].id),status);}catch(error){console.error("Reservation customer notification failed",error instanceof Error?error.message:String(error));}}
    return updated.rowCount ? `نوبت «${updated.rows[0].service_name}» با موفقیت ${status === "confirmed" ? "تأیید" : "لغو"} شد.`+(notificationSent?"":"\n⚠️ پیام اطلاع‌رسانی به مشتری ارسال نشد؛ لطفاً خودت به مشتری خبر بده.") : "نوبت پیدا نشد یا قبلاً تعیین‌تکلیف شده است.";
  }
  return "دستور را متوجه نشدم. از دکمه‌های منو استفاده کن یا «راهنما» را بفرست.";
}

const rubikaNameCache = new Map<string, {displayName: string|null; username: string|null; expires: number}>();
export async function managementWebhook(request: Request, platform: Platform, pathSecret: string | undefined, env: Env, pool: Pool, setRequestContext?: (patch: {userId?: string; publicSlug?: string; managementPlatform?: string; managementExternalUserId?: string; managementTokenHash?: string; managementWebhookSecretHash?: string}) => void): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const supplied = platform === "telegram" ? request.headers.get("x-telegram-bot-api-secret-token") || "" : pathSecret || "";
  setRequestContext?.({managementPlatform:platform,managementWebhookSecretHash:supplied?sha256(supplied):""});
  let body: Record<string, any>;
  try { body = await request.json() as Record<string, any>; } catch { return json({ error: "Invalid update" }, 400); }
  const update = normalizeUpdate(platform, body);
  if (!update.senderId || !update.chatId || !update.isPrivate) return json({ ok: true });
  setRequestContext?.({managementPlatform:platform,managementExternalUserId:update.senderId});
  // Integration auth + dedupe claim in ONE logical query (was two).
  // The dedupe insert only runs when the secret hash matches; Rubika
  // button/contact keys carry no event second (the two endpoint shapes
  // can differ by 1-2s): same key within 10s = one tap, after that a
  // genuine repeat tap processes again. Other keys stay claim-once.
  const stored = await pool.query(`WITH integ AS (
      SELECT encrypted_token,webhook_secret_hash,webhook_url,updated_at
      FROM public.central_bot_integrations WHERE platform=$1 AND status='active' LIMIT 1
    ), claim AS (
      INSERT INTO public.management_channel_updates(platform,update_key)
      SELECT $1,$2 FROM integ WHERE integ.webhook_secret_hash=$3
      ON CONFLICT (platform,update_key) DO UPDATE SET received_at=now()
      WHERE (management_channel_updates.update_key LIKE 'rubika:btn:%' OR management_channel_updates.update_key LIKE 'rubika:contact:%')
        AND management_channel_updates.received_at<now()-interval '10 seconds'
      RETURNING update_key
    )
    SELECT integ.encrypted_token,integ.webhook_secret_hash,integ.webhook_url,integ.updated_at,
      EXISTS(SELECT 1 FROM claim) AS claimed
    FROM integ`, [platform, update.updateKey, sha256(supplied)]);
  if (!stored.rowCount) return json({ error: "Management bot is not configured" }, 404);
  const token = decryptToken(String(stored.rows[0].encrypted_token), env);
  if (!safeEqualHex(sha256(supplied), String(stored.rows[0].webhook_secret_hash))) return json({ error: "Unauthorized" }, 401);
  if (!stored.rows[0].claimed) return json({ ok: true, duplicate: true });
  // getChat (name lookup) runs in parallel with the dedupe claim instead of
  // serially before it; the name is only needed once handling starts.
  let nameLookup: Promise<void>|null = null;
  if (platform === "rubika" && !update.displayName) {
    const cached = rubikaNameCache.get(update.chatId);
    if (cached && cached.expires > Date.now()) { update.displayName = cached.displayName; if (!update.username) update.username = cached.username; }
    else nameLookup = (async () => { try { const info = rubikaChatDisplayName(await callBot(platform, token, "getChat", { chat_id: update.chatId })); if (info.displayName) update.displayName = info.displayName; if (!update.username && info.username) update.username = info.username; rubikaNameCache.set(update.chatId, { displayName: update.displayName, username: update.username, expires: Date.now() + 3600_000 }); }
      catch (error) { console.error("Rubika getChat failed (central)", error instanceof Error ? error.message : String(error)); } })();
  }
  if (nameLookup) await nameLookup;
  if (platform === "rubika" && stored.rows[0].webhook_url && new Date(stored.rows[0].updated_at).getTime() < Date.parse("2026-12-31T16:45:00Z")) {
    // One-time self-heal, atomically claimed: exactly one request registers
    // ReceiveUpdate+ReceiveInlineMessage; concurrent/duplicate deliveries
    // skip it instead of re-registering endpoints on every message.
    const claim = await pool.query("UPDATE public.central_bot_integrations SET updated_at=now() WHERE platform=$1 AND updated_at<$2 RETURNING platform", [platform, new Date("2026-12-31T16:45:00Z")]).catch(() => ({ rowCount: 0 }));
    if (claim.rowCount) {
      try { for (const type of ["ReceiveUpdate", "ReceiveInlineMessage"]) await callBot(platform, token, "updateBotEndpoints", { url: String(stored.rows[0].webhook_url), type }); }
      catch (error) { console.error("Rubika endpoint self-heal failed", error); }
    }
  }
  try {
    const publicStart = update.text.match(/^(?:\/start(?:@[a-z0-9_]+)?|start|شروع)\s+biz_([A-Za-z0-9_-]{3,100})$/i);
    if (publicStart) {
      await handlePublicBotMessage(pool,platform,token,update,env,publicStart[1],patch=>setRequestContext?.(patch));
      return json({ok:true,publicBusiness:true});
    }
    const linkMatch = update.text.match(/^(?:\/start|\/link|link)\s+((?!biz_)[A-Za-z0-9_-]{20,100})$/i);
    if (linkMatch) {
      const tokenHash = sha256(linkMatch[1]);
      setRequestContext?.({managementTokenHash:tokenHash});
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const challenge = await client.query("SELECT id,user_id FROM public.telegram_link_challenges WHERE token_hash=$1 AND platform=$2 AND consumed_at IS NULL AND expires_at>now() FOR UPDATE", [tokenHash, platform]);
        if (!challenge.rowCount) { await client.query("ROLLBACK"); await sendMessage(pool,platform, token, update.chatId, "کد اتصال معتبر نیست یا منقضی شده است. از پنل یک کد تازه بساز."); return json({ ok: true }); }
        const userId = String(challenge.rows[0].user_id);
        setRequestContext?.({userId});
        await client.query("SELECT set_config('app.user_id',$1,true)",[userId]);
        const existing = await client.query("SELECT user_id FROM public.management_channel_accounts WHERE platform=$1 AND external_user_id=$2 FOR UPDATE", [platform, update.senderId]);
        if (existing.rowCount && String(existing.rows[0].user_id) !== userId) { await client.query("ROLLBACK"); await sendMessage(pool,platform, token, update.chatId, "این حساب پیام‌رسان قبلاً به حساب دیگری متصل شده است."); return json({ ok: true }); }
        await client.query("UPDATE public.telegram_link_challenges SET consumed_at=now() WHERE id=$1", [challenge.rows[0].id]);
        await client.query(`INSERT INTO public.management_channel_accounts(platform,external_user_id,external_chat_id,user_id,username,display_name)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(platform,external_user_id) DO UPDATE SET external_chat_id=EXCLUDED.external_chat_id,username=EXCLUDED.username,display_name=EXCLUDED.display_name,last_seen_at=now()`,
          [platform, update.senderId, update.chatId, userId, update.username, update.displayName]);
        if (platform === "telegram" && /^\d+$/.test(update.senderId)) {
          const legacy = await client.query("SELECT user_id FROM public.customer_telegram_accounts WHERE telegram_user_id=$1 FOR UPDATE", [update.senderId]);
          if (!legacy.rowCount || String(legacy.rows[0].user_id) === userId) {
            await client.query(`INSERT INTO public.customer_telegram_accounts(user_id,telegram_user_id,telegram_username,linked_at,last_seen_at)
              VALUES($1,$2::bigint,$3,now(),now()) ON CONFLICT(telegram_user_id) DO UPDATE SET telegram_username=EXCLUDED.telegram_username,last_seen_at=now()`,
              [userId, update.senderId, update.username]);
          }
        }
        await client.query("COMMIT");
        const existingPublicSession=await pool.query("SELECT workspace_slug FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,update.senderId]);
        if(existingPublicSession.rowCount){
          setRequestContext?.({publicSlug:String(existingPublicSession.rows[0].workspace_slug)});
          await pool.query("UPDATE public.public_bot_sessions SET bot_mode='management',last_seen_at=now() WHERE platform=$1 AND external_user_id=$2",[platform,update.senderId]);
        }
        const linkedWorkspaces=await workspacesForUser(pool,userId);
        if(linkedWorkspaces.length>1){
          const selectionKeyboard=linkedWorkspaces.map((item:any,index:number)=>[{text:`انتخاب فضای کاری ${index+1}`}]);
          selectionKeyboard.push([{text:"فضاهای کاری"},{text:"راهنما"}]);
          const workspaceNames=linkedWorkspaces.map((item:any,index:number)=>`${index+1}. ${item.name}`).join("\n");
          await sendMessage(pool,platform,token,update.chatId,"اتصال حساب مدیر با موفقیت انجام شد.\n\nاین حساب اکنون به پنل شما متصل است. برای مدیریت، یکی از فضاهای کاری زیر را انتخاب کن. فضای کاری محیط مستقل هر کسب‌وکار است و محصولات، سفارش‌ها و تنظیمات آن جداست:\n\n"+workspaceNames,selectionKeyboard);
        }else if(linkedWorkspaces.length===1){
          await pool.query("UPDATE public.management_channel_accounts SET active_workspace_id=$3 WHERE platform=$1 AND external_user_id=$2",[platform,update.senderId,linkedWorkspaces[0].id]);
          const type=await workspaceProfileType(pool,String(linkedWorkspaces[0].id));
          await sendMessage(pool,platform,token,update.chatId,"اتصال حساب مدیر با موفقیت انجام شد و فضای کاری «"+linkedWorkspaces[0].name+"» انتخاب شد.\nاز این پس /start را بفرست تا منوی مدیریت کسب‌وکار نمایش داده شود.",managementKeyboard(type));
        }else{
          await sendMessage(pool,platform,token,update.chatId,"اتصال حساب مدیر با موفقیت انجام شد. برای شروع، دستور «ساخت فضای کاری نام کسب‌وکار» را بفرست.");
        }
        return json({ ok: true, linked: true });
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally { client.release(); }
    }
    if(update.contact){
      const contactSession=await pool.query("SELECT workspace_slug FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,update.senderId]);
      if(contactSession.rowCount){
        await handlePublicBotMessage(pool,platform,token,update,env,String(contactSession.rows[0].workspace_slug),patch=>setRequestContext?.(patch));
        return json({ok:true,publicBusiness:true,contact:true});
      }
      if(update.contact.invalid||!update.contact.phone)await sendMessage(pool,platform,token,update.chatId,"شماره ارسالی قابل تأیید نیست؛ دکمه «📱 ارسال شماره موبایل» را با حساب خودت در گفت‌وگوی خصوصی بزن.",optionKeyboard(["🏠 منوی اصلی"],true));
      else await sendMessage(pool,platform,token,update.chatId,"شماره موبایل دریافت شد ✅\nبرای رزرو یا سفارش، لینک اختصاصی کسب‌وکار را باز کن؛ شماره برای ادامه لازم است و بدون آن ثبت انجام نمی‌شود.",publicBotKeyboard(false,update.contact.phone));
      return json({ok:true,contact:true});
    }
    const incomingCommand=normalizeText(update.text);
    const switchToPublic=/^(?:🛍️\s*)?(?:بازگشت به ربات عمومی|ورود به ربات عمومی|حالت مشتری)$/.test(incomingCommand);
    const switchToManagement=/^(?:🔐\s*)?(?:ورود به مدیریت کسب‌وکار|ورود به مدیریت|مدیریت کسب‌وکار|مدیریت)$/.test(incomingCommand);
    if(switchToPublic){
      const publicSession=await pool.query("SELECT workspace_slug FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,update.senderId]);
      if(publicSession.rowCount){
        await handlePublicBotMessage(pool,platform,token,update,env,String(publicSession.rows[0].workspace_slug),patch=>setRequestContext?.(patch));
        return json({ok:true,publicBusiness:true});
      }
      await sendMessage(pool,platform,token,update.chatId,"هنوز وارد صفحه عمومی هیچ کسب‌وکاری نشده‌ای. لینک عمومی کسب‌وکار را باز کن تا این گزینه فعال شود.");
      return json({ok:true,publicBusiness:false});
    }
    if(!switchToManagement){
      const publicSession=await pool.query("SELECT workspace_slug FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 AND bot_mode='public' LIMIT 1",[platform,update.senderId]);
      if(publicSession.rowCount){
        await handlePublicBotMessage(pool,platform,token,update,env,String(publicSession.rows[0].workspace_slug),patch=>setRequestContext?.(patch));
        return json({ok:true,publicBusiness:true});
      }
    }
    const linked = await pool.query("SELECT user_id,active_workspace_id FROM public.management_channel_accounts WHERE platform=$1 AND external_user_id=$2", [platform, update.senderId]);
    if (!linked.rowCount) {
      if(switchToManagement){
        await sendMessage(pool,platform,token,update.chatId,"این حساب هنوز به پنل مدیریت متصل نیست. وارد پنل کسب‌وکار شو، بخش «اتصال حساب مدیر به ربات مدیریت مرکزی» را باز کن و کد یک‌بارمصرف را بساز؛ سپس دستور اتصال را همین‌جا بفرست.",publicBotKeyboard());
        return json({ok:true,linked:false,managementLinkRequired:true});
      }
      const publicSession = await pool.query("SELECT workspace_slug FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,update.senderId]);
      if(publicSession.rowCount){
        await handlePublicBotMessage(pool,platform,token,update,env,String(publicSession.rows[0].workspace_slug),patch=>setRequestContext?.(patch));
        return json({ok:true,publicBusiness:true});
      }
      await sendMessage(pool,platform, token, update.chatId, "برای استفاده از ربات عمومی، لینک اختصاصی کسب‌وکار را باز کن. برای مدیریت کسب‌وکار خودت، ابتدا حساب پیام‌رسان را از پنل به ربات مدیریت مرکزی متصل کن.");
      return json({ ok: true, linked: false });
    }
    const userId=String(linked.rows[0].user_id);
    setRequestContext?.({userId});
    if(switchToManagement){
      const modeSession=await pool.query("SELECT workspace_slug FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,update.senderId]);
      if(modeSession.rowCount){
        setRequestContext?.({publicSlug:String(modeSession.rows[0].workspace_slug)});
        await pool.query("UPDATE public.public_bot_sessions SET bot_mode='management',last_seen_at=now() WHERE platform=$1 AND external_user_id=$2",[platform,update.senderId]);
      }
      deferBotWork(pool.query("UPDATE public.management_channel_accounts SET last_seen_at=now() WHERE platform=$1 AND external_user_id=$2", [platform, update.senderId]));
      const activeWorkspace=await workspaceForUser(pool,userId,platform,update.senderId);
      if(!activeWorkspace){
        await sendMessage(pool,platform,token,update.chatId,"حالت مدیریت فعال شد. برای شروع، دستور «ساخت فضای کاری نام کسب‌وکار» را بفرست.");
      }else{
        const activeType=await workspaceProfileType(pool,String(activeWorkspace.id));
        const managementMenu=managementKeyboard(activeType);
        if(modeSession.rowCount)managementMenu.push([{text:"🛍️ بازگشت به ربات عمومی"}]);
        await sendMessage(pool,platform,token,update.chatId,`حالت مدیریت فعال شد. فضای کاری فعال: «${activeWorkspace.name}».\nبرای تغییر فضای کاری، «فضاهای کاری» را انتخاب کن.`,managementMenu);
      }
      return json({ok:true,managementMode:true});
    }
    deferBotWork(pool.query("UPDATE public.management_channel_accounts SET last_seen_at=now() WHERE platform=$1 AND external_user_id=$2", [platform, update.senderId]));
    const normalized=normalizeText(update.text);
    const createMatch=normalized.match(/^(?:ساخت|ایجاد) فضای کاری\s+(.+)$/);
    if(createMatch){
      try{
        const created=await createFirstWorkspace(pool,userId,platform,update.senderId,createMatch[1]);
        if(!created.created){
          await sendMessage(pool,platform,token,update.chatId,`برای این حساب قبلاً فضای کاری «${created.workspace.name}» ساخته شده است. برای جابه‌جایی بین فضاها، «فضاهای کاری» را بفرست.`,[[{text:"فضاهای کاری"},{text:"راهنما"}]]);
        }else{
          await sendMessage(pool,platform,token,update.chatId,`🎉 فضای کاری «${created.workspace.name}» ساخته شد و پلن شروع رایگان فعال شد.\n\nاز همین ربات می‌توانی اطلاعات کسب‌وکار، کالاها و خدمات، دانش پاسخ‌گویی هوشمند، سفارش‌ها و نوبت‌ها را مدیریت کنی؛ نیازی به ساخت ربات اختصاصی نیست.\n\nبرای دیدن امکانات، «راهنما» را بفرست.`,managementKeyboard("general"));
        }
      }catch(error){
        await sendMessage(pool,platform,token,update.chatId,error instanceof Error?error.message:"ساخت فضای کاری انجام نشد.");
      }
      return json({ok:true,workspaceCreated:true});
    }
    const availableWorkspaces=await workspacesForUser(pool,userId);
    const listCommand=/^(?:🏢\s*)?(?:فضاهای کاری|فضاهای‌کاری|انتخاب فضای کاری|workspace(?:s)?)$/.test(normalized);
    const selectMatch=normalized.match(/^(?:انتخاب|تغییر) فضای کاری\s*#?\s*(\d+)(?:\s*[-—–:]\s*.+)?$|^workspace\s+(\d+)$|^(\d+)$/);
    if(listCommand){
      if(!availableWorkspaces.length){
        await sendMessage(pool,platform,token,update.chatId,"هنوز فضای کاری نداری. برای شروع این دستور را بفرست:\nساخت فضای کاری نام کسب‌وکار");
      }else{
        const current=await pool.query("SELECT active_workspace_id FROM public.management_channel_accounts WHERE platform=$1 AND external_user_id=$2",[platform,update.senderId]);
        const activeId=String(current.rows[0]?.active_workspace_id||"");
        const list=availableWorkspaces.map((item:any,index:number)=>`${index+1}. ${item.name}${String(item.id)===activeId?" ✓ (فعال)":""}`).join("\n");
        const selectionKeyboard=availableWorkspaces.map((item:any,index:number)=>[{text:`انتخاب فضای کاری ${index+1}`}]);
        selectionKeyboard.push([{text:"🏠 منوی اصلی"}]);
        await sendMessage(pool,platform,token,update.chatId,"🏢 انتخاب فضای کاری\n\nفضای کاری یعنی محیط مستقل هر کسب‌وکار؛ محصولات، سفارش‌ها، نوبت‌ها و تنظیمات هر فضا جدا نگهداری می‌شود.\n\nفضای فعال فعلی با ✓ مشخص شده است. با زدن دکمه مربوط به کسب‌وکار، عملیات مدیریتی به همان فضا منتقل می‌شود.\n\n"+list,selectionKeyboard);
      }
      return json({ok:true,workspaceList:true});
    }
    if(selectMatch){
      const requestedIndex=selectMatch[1]||selectMatch[2]||selectMatch[3];
      const index=Number(requestedIndex)-1;
      const selected=availableWorkspaces[index];
      if(!selected){
        await sendMessage(pool,platform,token,update.chatId,"شماره فضای کاری معتبر نیست. برای مشاهده فهرست، «فضاهای کاری» را بفرست.");
      }else{
        const saved=await pool.query("UPDATE public.management_channel_accounts SET active_workspace_id=$3 WHERE platform=$1 AND external_user_id=$2 AND user_id=$4 RETURNING active_workspace_id",[platform,update.senderId,selected.id,userId]);
        if(!saved.rowCount){
          await sendMessage(pool,platform,token,update.chatId,"تغییر فضای کاری ذخیره نشد. ابتدا اتصال حساب مدیریت را از پنل بررسی و دوباره تلاش کن.");
          return json({ok:true,workspaceSelected:false});
        }
        const type=await workspaceProfileType(pool,String(selected.id));
        const nextKeyboard=managementKeyboard(type);
        const publicSession=await pool.query("SELECT 1 FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,update.senderId]);
        if(publicSession.rowCount)nextKeyboard.push([{text:"🛍️ بازگشت به ربات عمومی"}]);
        await sendMessage(pool,platform,token,update.chatId,`✓ فضای کاری فعال شد: «${selected.name}»\nاز این لحظه همه عملیات مدیریتی، فهرست محصولات، سفارش‌ها، نوبت‌ها و تنظیمات فقط برای همین کسب‌وکار انجام می‌شود.`,nextKeyboard);
      }
      return json({ok:true,workspaceSelected:Boolean(selected)});
    }
    const workspace = await workspaceForUser(pool,userId,platform,update.senderId);
    if (!workspace) {
      await sendMessage(pool,platform, token, update.chatId, "به ربات مدیریت خوش آمدی. برای شروع، بدون ساخت ربات اختصاصی کسب‌وکار، نام فضای کاری‌ات را با این دستور ثبت کن:\nساخت فضای کاری نام کسب‌وکار");
      return json({ ok: true, workspace: false });
    }
    const profileType = await workspaceProfileType(pool, String(workspace.id));
    const answer = await handleCommand(pool, String(workspace.id), userId, update.text, profileType, env);
    const isRootMenu=/^(?:\/start|شروع|منو|منوی اصلی|🏠 منوی اصلی)$/.test(normalizeText(update.text));
    const hasPublicSession=await pool.query("SELECT 1 FROM public.public_bot_sessions WHERE platform=$1 AND external_user_id=$2 LIMIT 1",[platform,update.senderId]);
    const addHome=(source:{text:string}[][])=> {
      const rows=source.map(row=>row.map(item=>({...item})));
      if(!isRootMenu&&!rows.some(row=>row.some(item=>normalizeText(item.text)==="🏠 منوی اصلی")))rows.push([{text:"🏠 منوی اصلی"}]);
      if(hasPublicSession.rowCount&&!rows.some(row=>row.some(item=>normalizeText(item.text)==="🛍️ بازگشت به ربات عمومی")))rows.push([{text:"🛍️ بازگشت به ربات عمومی"}]);
      return rows;
    };
    if(typeof answer==="string"){
      await sendMessage(pool,platform,token,update.chatId,answer,addHome(managementKeyboard(profileType)));
    }else{
      await sendMessage(pool,platform,token,update.chatId,answer.text,addHome(answer.keyboard||managementKeyboard(profileType)));
      for(const photo of (answer as any).photos||[]){
        try{await sendOrderImage(platform,token,update.chatId,photo.image,photo.caption);}
        catch(error){console.error("Central management order image delivery failed",error instanceof Error?error.message:String(error));}
      }
    }
    return json({ ok: true });
  } catch (error) {
    // Release the dedupe claim: a failed attempt must not swallow Rubika's
    // retry as "duplicate" — that is how a received phone got no reply.
    await pool.query("DELETE FROM public.management_channel_updates WHERE platform=$1 AND update_key=$2", [platform, update.updateKey]).catch(() => undefined);
    console.error("Central webhook processing failed, dedupe released for retry", platform, error instanceof Error ? error.message : String(error));
    return json({ error: "processing failed" }, 503);
  }
}
