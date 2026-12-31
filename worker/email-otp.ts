// Email verification one-time codes (6 digits) for panel accounts.
//
// Pure/testable helpers plus a thin provider abstraction over the Gmail, Resend and
// Brevo HTTP APIs. The worker endpoints (worker/index.ts) own session handling
// and persistence (db/migrations/0054_email_verification_codes.sql); this
// module only generates/hashes codes and delivers them by email.
//
// Security notes:
// - Codes are generated with crypto.getRandomValues (rejection sampling, no
//   modulo bias) and are never logged or stored in plaintext anywhere here.
// - Only the SHA-256 hash of `${pepper}:${code}` (hex) is meant to be stored.
//   The pepper is a server secret supplied by the caller (e.g.
//   BETTER_AUTH_SECRET or a dedicated EMAIL_OTP_PEPPER); it is a parameter so
//   this module stays pure and tests can pin the hash formula.
// - If no email provider is configured, sendEmailCode fails loudly with
//   { ok: false, reason: "not_configured" } instead of pretending success,
//   so signup can never silently strand a user without a code.

export const EMAIL_CODE_LENGTH = 6;
/** A code is valid for 10 minutes after it is issued. */
export const EMAIL_CODE_EXPIRY_SECONDS = 10 * 60;
export const EMAIL_CODE_EXPIRY_MS = EMAIL_CODE_EXPIRY_SECONDS * 1000;
/** Wrong guesses allowed per issued code before it is locked. */
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
/** Minimum seconds between two code sends for the same user. */
export const EMAIL_CODE_RESEND_COOLDOWN_SECONDS = 60;

export interface EmailOtpEnv {
  /** Gmail API OAuth (preferred; sends from the owner's own Gmail). */
  GMAIL_CLIENT_ID?: string;
  GMAIL_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  /** Sender address, bare ("no-reply@example.com") or "Name <addr>". */
  EMAIL_FROM?: string;
  /** Optional display name for the sender (defaults to هیرا همراه). */
  EMAIL_FROM_NAME?: string;
}

export type EmailProvider = "gmail" | "resend" | "brevo";

export type SendEmailCodeResult =
  | { ok: true; provider: EmailProvider; id?: string }
  | {
      ok: false;
      reason: "not_configured" | "provider_error" | "network_error";
      provider?: EmailProvider;
      status?: number;
      message: string;
    };

const DEFAULT_FROM_NAME = "هیرا همراه";

/** Generate a uniformly random 6-digit code, e.g. "042317". */
export function generateEmailCode(): string {
  const range = 10 ** EMAIL_CODE_LENGTH;
  // Reject values in the incomplete final block so every code is equally
  // likely (no modulo bias).
  const limit = Math.floor(2 ** 32 / range) * range;
  const buf = new Uint32Array(1);
  let value: number;
  do {
    crypto.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return String(value % range).padStart(EMAIL_CODE_LENGTH, "0");
}

export function isValidEmailCodeFormat(code: unknown): code is string {
  return typeof code === "string" && /^[0-9]{6}$/.test(code);
}

/**
 * SHA-256 hex of `${pepper}:${code}`. This exact value is what
 * app_email_code_issue/app_email_code_verify store and compare, so issue and
 * verify must both go through this helper with the same pepper.
 */
export async function hashEmailCode(code: string, pepper: string): Promise<string> {
  const data = new TextEncoder().encode(`${pepper}:${code}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison (length difference is folded in). */
export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ba.length ^ bb.length;
  const len = Math.max(ba.length, bb.length);
  for (let i = 0; i < len; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

/** Hash `code` with `pepper` and compare against a stored hash, timing-safe. */
export async function verifyEmailCodeHash(
  code: string,
  pepper: string,
  expectedHash: string,
): Promise<boolean> {
  if (!isValidEmailCodeFormat(code) || !expectedHash) return false;
  return timingSafeEqual(await hashEmailCode(code, pepper), expectedHash);
}

/** Expiry instant for a code issued at `now` (ms epoch). */
export function emailCodeExpiresAt(now: number = Date.now()): Date {
  return new Date(now + EMAIL_CODE_EXPIRY_MS);
}

export function isEmailCodeExpired(
  expiresAt: Date | string | number,
  now: number = Date.now(),
): boolean {
  const expiry = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  return !Number.isFinite(expiry) || expiry <= now;
}

/**
 * Seconds the user must still wait before a resend is allowed, given the
 * last send time. 0 means a resend is allowed now.
 */
export function emailCodeResendRetryAfterSeconds(
  lastSentAt: Date | string | number | null | undefined,
  now: number = Date.now(),
): number {
  if (lastSentAt == null) return 0;
  const sent = lastSentAt instanceof Date ? lastSentAt.getTime() : new Date(lastSentAt).getTime();
  if (!Number.isFinite(sent)) return 0;
  const elapsedSeconds = (now - sent) / 1000;
  return Math.max(0, Math.ceil(EMAIL_CODE_RESEND_COOLDOWN_SECONDS - elapsedSeconds));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface EmailCodeMessage {
  subject: string;
  text: string;
  html: string;
}

/** Persian verification email. Contains the code only — deliberately no link. */
export function buildEmailCodeMessage(code: string, name?: string): EmailCodeMessage {
  const greeting = name?.trim() ? `${name.trim()} عزیز،` : "سلام،";
  const subject = "کد تأیید ایمیل هیرا همراه";
  const text = [
    greeting,
    "",
    `کد تأیید ایمیل تو در هیرا همراه: ${code}`,
    "",
    `این کد تا ${EMAIL_CODE_EXPIRY_SECONDS / 60} دقیقه معتبر است. آن را در صفحهٔ تأیید ایمیل وارد کن.`,
    "اگر تو این کد را درخواست نکردی، این ایمیل را نادیده بگیر؛ هیچ‌کس از طرف هیرا همراه این کد را از تو نمی‌خواهد.",
  ].join("\n");
  const html = [
    '<div dir="rtl" lang="fa" style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;color:#1f2937">',
    `<p>${escapeHtml(greeting)}</p>`,
    "<p>کد تأیید ایمیل تو در هیرا همراه:</p>",
    `<p dir="ltr" style="font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;margin:16px 0">${escapeHtml(code)}</p>`,
    `<p>این کد تا ${EMAIL_CODE_EXPIRY_SECONDS / 60} دقیقه معتبر است. آن را در صفحهٔ تأیید ایمیل وارد کن.</p>`,
    "<p>اگر تو این کد را درخواست نکردی، این ایمیل را نادیده بگیر؛ هیچ‌کس از طرف هیرا همراه این کد را از تو نمی‌خواهد.</p>",
    "</div>",
  ].join("");
  return { subject, text, html };
}

/** Split "Name <addr@example.com>" or a bare address into name + address. */
export function parseEmailFrom(from: string): { name?: string; email: string } {
  const match = from.trim().match(/^(.*?)\s*<\s*([^<>\s]+)\s*>$/);
  if (match) {
    const name = match[1].replace(/^"|"$/g, "").trim();
    return name ? { name, email: match[2] } : { email: match[2] };
  }
  return { email: from.trim() };
}

/**
 * Which provider would send, or null when email is not configured.
 * Gmail wins when fully configured, then Resend, then Brevo. Credentials
 * without EMAIL_FROM count as not configured (there is no valid sender).
 */
export function resolveEmailProvider(env: EmailOtpEnv): EmailProvider | null {
  if (!env.EMAIL_FROM?.trim()) return null;
  if (env.GMAIL_CLIENT_ID?.trim() && env.GMAIL_CLIENT_SECRET?.trim() && env.GMAIL_REFRESH_TOKEN?.trim()) return "gmail";
  if (env.RESEND_API_KEY?.trim()) return "resend";
  if (env.BREVO_API_KEY?.trim()) return "brevo";
  return null;
}

type FetchFn = typeof fetch;


function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** RFC 2047 encoded-word for non-ASCII header values (Persian subject/name). */
function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(value)))}?=`;
}

/** Build the base64url RFC 822 message the Gmail API `raw` field expects. */
export function buildGmailRawMessage(fromName: string, fromEmail: string, to: string, message: EmailCodeMessage): string {
  const boundary = "hira-email-otp-boundary";
  const lines = [
    `From: ${encodeHeader(fromName)} <${fromEmail}>`,
    `To: ${to}`,
    `Subject: ${encodeHeader(message.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    btoa(String.fromCharCode(...new TextEncoder().encode(message.text))),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    btoa(String.fromCharCode(...new TextEncoder().encode(message.html))),
    `--${boundary}--`,
    "",
  ];
  return base64UrlEncode(new TextEncoder().encode(lines.join("\r\n")));
}

async function sendViaGmail(
  env: EmailOtpEnv,
  fromName: string,
  fromEmail: string,
  to: string,
  message: EmailCodeMessage,
  fetchFn: FetchFn,
): Promise<SendEmailCodeResult> {
  let tokenResponse: Response;
  try {
    tokenResponse = await fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.GMAIL_CLIENT_ID as string,
        client_secret: env.GMAIL_CLIENT_SECRET as string,
        refresh_token: env.GMAIL_REFRESH_TOKEN as string,
        grant_type: "refresh_token",
      }).toString(),
    });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    console.error(`[email-otp] gmail token request failed (network): ${detail}`);
    return { ok: false, reason: "network_error", provider: "gmail", message: detail };
  }
  const tokenBody = await tokenResponse.text().catch(() => "");
  let accessToken: string | undefined;
  try {
    const parsed = JSON.parse(tokenBody) as { access_token?: unknown };
    if (typeof parsed.access_token === "string") accessToken = parsed.access_token;
  } catch { /* handled below */ }
  if (!tokenResponse.ok || !accessToken) {
    console.error(`[email-otp] gmail token exchange rejected: HTTP ${tokenResponse.status} ${tokenBody.slice(0, 300)}`);
    return { ok: false, reason: "provider_error", provider: "gmail", status: tokenResponse.status, message: `gmail token HTTP ${tokenResponse.status}` };
  }

  let response: Response;
  try {
    response = await fetchFn("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: buildGmailRawMessage(fromName, fromEmail, to, message) }),
    });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    console.error(`[email-otp] gmail send request failed (network): ${detail}`);
    return { ok: false, reason: "network_error", provider: "gmail", message: detail };
  }
  const bodyText = await response.text().catch(() => "");
  if (!response.ok) {
    console.error(`[email-otp] gmail rejected the verification email: HTTP ${response.status} ${bodyText.slice(0, 300)}`);
    return { ok: false, reason: "provider_error", provider: "gmail", status: response.status, message: `gmail HTTP ${response.status}` };
  }
  let id: string | undefined;
  try {
    const parsed = JSON.parse(bodyText) as { id?: unknown };
    if (typeof parsed.id === "string") id = parsed.id;
  } catch { /* 2xx still means accepted */ }
  return { ok: true, provider: "gmail", id };
}

/**
 * Send `code` to `to` via Gmail (GMAIL_CLIENT_ID/SECRET/REFRESH_TOKEN +
 * EMAIL_FROM), Resend (RESEND_API_KEY + EMAIL_FROM) or Brevo
 * (BREVO_API_KEY + EMAIL_FROM[/EMAIL_FROM_NAME]). Never fakes success:
 * unconfigured or failing providers return ok:false and log the cause
 * (without the code or any secret) via console.error.
 */
export async function sendEmailCode(
  env: EmailOtpEnv,
  to: string,
  code: string,
  name?: string,
  fetchFn: FetchFn = fetch,
): Promise<SendEmailCodeResult> {
  const provider = resolveEmailProvider(env);
  if (!provider) {
    const missing = !env.EMAIL_FROM?.trim()
      ? "EMAIL_FROM is not set"
      : "neither Gmail OAuth (GMAIL_CLIENT_ID/GMAIL_CLIENT_SECRET/GMAIL_REFRESH_TOKEN), RESEND_API_KEY nor BREVO_API_KEY is set";
    console.error(
      `[email-otp] cannot send verification code: email provider not configured (${missing}). ` +
        "Set Gmail OAuth, RESEND_API_KEY or BREVO_API_KEY plus EMAIL_FROM in the worker environment.",
    );
    return { ok: false, reason: "not_configured", message: `Email provider not configured: ${missing}` };
  }

  const message = buildEmailCodeMessage(code, name);
  const from = parseEmailFrom(env.EMAIL_FROM as string);
  const fromName = env.EMAIL_FROM_NAME?.trim() || from.name || DEFAULT_FROM_NAME;

  if (provider === "gmail") return sendViaGmail(env, fromName, from.email, to, message, fetchFn);

  let url: string;
  let init: RequestInit;
  if (provider === "resend") {
    url = "https://api.resend.com/emails";
    init = {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `${fromName} <${from.email}>`,
        to: [to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    };
  } else {
    url = "https://api.brevo.com/v3/smtp/email";
    init = {
      method: "POST",
      headers: {
        "api-key": env.BREVO_API_KEY as string,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: fromName, email: from.email },
        to: [name?.trim() ? { email: to, name: name.trim() } : { email: to }],
        subject: message.subject,
        textContent: message.text,
        htmlContent: message.html,
      }),
    };
  }

  let response: Response;
  try {
    response = await fetchFn(url, init);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    console.error(`[email-otp] ${provider} request failed (network): ${detail}`);
    return { ok: false, reason: "network_error", provider, message: detail };
  }

  const bodyText = await response.text().catch(() => "");
  if (!response.ok) {
    console.error(
      `[email-otp] ${provider} rejected the verification email: HTTP ${response.status} ${bodyText.slice(0, 300)}`,
    );
    return {
      ok: false,
      reason: "provider_error",
      provider,
      status: response.status,
      message: `${provider} HTTP ${response.status}`,
    };
  }

  let id: string | undefined;
  try {
    const parsed = JSON.parse(bodyText) as { id?: unknown; messageId?: unknown };
    if (typeof parsed.id === "string") id = parsed.id;
    else if (typeof parsed.messageId === "string") id = parsed.messageId;
  } catch {
    // A 2xx with a non-JSON body still means the provider accepted the mail.
  }
  return { ok: true, provider, id };
}
