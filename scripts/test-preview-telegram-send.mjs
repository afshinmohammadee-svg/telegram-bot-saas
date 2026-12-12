import assert from "node:assert/strict";

const baseUrl = process.env.PREVIEW_BASE_URL;
const ownerEmail = process.env.PREVIEW_OWNER_EMAIL;
const ownerPassword = process.env.PREVIEW_OWNER_PASSWORD;

const test = {
  conversationId: "0efd9b25-95d9-4655-942d-edb55248c483",
  expectedUsername: "Afshin856126",
  expectedChatId: "70020856",
  expectedAccountName: "ربات پاسخگوی فروشگاه هیرا",
  idempotencyKey: "preview_legacy_reply_smoke_20261211",
  message: "🧪 تست ارسال از صندوق ورودی آزمایشی انجام شد. اگر این پیام را دریافت کردی، اتصال ارسال پاسخ تلگرام درست کار می‌کند."
};

if (!baseUrl || !ownerEmail || !ownerPassword) {
  throw new Error("Set PREVIEW_BASE_URL, PREVIEW_OWNER_EMAIL and PREVIEW_OWNER_PASSWORD.");
}

const base = new URL(baseUrl);
if (
  base.protocol !== "https:" ||
  !base.hostname.includes("cloudflare-preview") ||
  !base.hostname.endsWith(".workers.dev")
) {
  throw new Error("Safety check: this test can run only against the Cloudflare Preview Worker.");
}

async function signIn() {
  const response = await fetch(new URL("/api/auth/sign-in/email", base), {
    method: "POST",
    headers: { "content-type": "application/json", origin: base.origin },
    body: JSON.stringify({ email: ownerEmail, password: ownerPassword, rememberMe: true })
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `Preview owner sign-in failed: HTTP ${response.status} ${JSON.stringify(body)}`);

  const setCookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const cookie = setCookies
    .flatMap(value => value.split(/,(?=\s*[^;,\s]+=)/g))
    .map(value => value.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
  assert.ok(cookie, "No Preview owner session cookie returned.");
  return cookie;
}

async function api(path, cookie, options = {}) {
  return fetch(new URL(path, base), {
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      cookie,
      origin: base.origin,
      ...options.headers
    }
  });
}

const cookie = await signIn();
const path = `/api/inbox/legacy/${test.conversationId}`;
const beforeResponse = await api(path, cookie);
const before = await beforeResponse.json().catch(() => ({}));
assert.equal(beforeResponse.status, 200, `Could not read the designated Preview test conversation: ${JSON.stringify(before)}`);

const conversation = before.conversation || {};
assert.equal(conversation.username, test.expectedUsername, "Safety check failed: this is not the designated test Telegram user.");
assert.equal(conversation.external_conversation_id, test.expectedChatId, "Safety check failed: unexpected Telegram chat ID.");
assert.equal(conversation.account_name, test.expectedAccountName, "Safety check failed: unexpected Telegram bot.");
assert.equal(conversation.reply_account_available, true, "No active Telegram account is linked to this legacy bot.");
assert.equal(before.canReply, true, "Preview owner does not have permission to reply.");

const priorTestMessage = (before.messages || []).find(message => message.text_body === test.message && message.sender_type === "bot_owner");
if (priorTestMessage) {
  assert.equal(priorTestMessage.delivery_status, "sent", "A prior test message exists but is not confirmed sent; refusing to send again.");
  console.log("Preview Telegram send test already passed: the designated idempotent test message is present and marked sent.");
  process.exit(0);
}

console.log("Preview test conversation verified; sending one owner-only test reply.");
const sendResponse = await api(path, cookie, {
  method: "POST",
  body: JSON.stringify({ text: test.message, idempotencyKey: test.idempotencyKey })
});
const sent = await sendResponse.json().catch(() => ({}));
assert.ok(
  sendResponse.status === 200 || sendResponse.status === 201,
  `Telegram test reply failed: HTTP ${sendResponse.status} ${JSON.stringify(sent)}`
);
assert.equal(sent.deliveryStatus, "sent", `Telegram provider did not confirm delivery: ${JSON.stringify(sent)}`);
assert.ok(sent.messageId, "No persisted message ID returned.");

const afterResponse = await api(path, cookie);
const after = await afterResponse.json().catch(() => ({}));
assert.equal(afterResponse.status, 200, "Could not reload the test conversation after sending.");
const persisted = (after.messages || []).find(message => message.id === sent.messageId);
assert.ok(persisted, "Sent test message was not found in the Inbox history.");
assert.equal(persisted.text_body, test.message, "Persisted message text does not match the test message.");
assert.equal(persisted.delivery_status, "sent", "Persisted message is not marked as sent.");

console.log("Preview Telegram send test passed: one idempotent message was confirmed in the designated owner test chat.");
