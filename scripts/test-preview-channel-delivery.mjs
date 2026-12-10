import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const baseUrl = process.env.PREVIEW_BASE_URL;
const email = process.env.PREVIEW_OWNER_EMAIL;
const password = process.env.PREVIEW_OWNER_PASSWORD;

if (!baseUrl || !email || !password) {
  throw new Error("Missing PREVIEW_BASE_URL or Preview owner credentials.");
}

const base = new URL(baseUrl);
if (
  base.protocol !== "https:" ||
  base.hostname !== "telegram-bot-saas-cloudflare-preview.afshin-mohammadee.workers.dev"
) {
  throw new Error("Safety check failed: refusing to send outside the exact Cloudflare Preview Worker.");
}

const signIn = await fetch(new URL("/api/auth/sign-in/email", base), {
  method: "POST",
  headers: { "content-type": "application/json", origin: base.origin },
  body: JSON.stringify({ email, password, rememberMe: true }),
});
const signInBody = await signIn.json().catch(() => ({}));
assert.equal(signIn.status, 200, `Preview owner sign-in failed: HTTP ${signIn.status} ${JSON.stringify(signInBody)}`);

const setCookies = typeof signIn.headers.getSetCookie === "function"
  ? signIn.headers.getSetCookie()
  : [signIn.headers.get("set-cookie")].filter(Boolean);
const cookie = setCookies.map(value => value.split(";")[0].trim()).filter(Boolean).join("; ");
assert.ok(cookie, "Preview owner sign-in did not return a session cookie.");

const inboxResponse = await fetch(new URL("/api/inbox", base), {
  headers: { cookie, origin: base.origin },
});
const inbox = await inboxResponse.json().catch(() => ({}));
assert.equal(inboxResponse.status, 200, `Inbox read failed: HTTP ${inboxResponse.status} ${JSON.stringify(inbox)}`);
assert.equal(inbox.canReply, true, "Preview owner does not have Inbox reply permission.");

const channels = ["telegram", "bale", "rubika"];
const selected = new Map();
for (const channel of channels) {
  const conversation = (inbox.conversations || []).find(
    item => item.kind === "channel" && item.channel === channel
  );
  assert.ok(conversation, `No existing Preview Inbox conversation found for ${channel}; no message sent for that channel.`);
  selected.set(channel, conversation);
}

for (const channel of channels) {
  const conversation = selected.get(channel);
  const stamp = new Date().toISOString();
  const idempotencyKey = `live-smoke-${channel}-${Date.now()}-${randomUUID().replaceAll("-", "")}`;
  const text = `پیام آزمایشی ارسال از صندوق ورودی ربات بیمه – ${channel} – ${stamp}؛ این پیام صرفاً برای تست است و نیازی به پاسخ ندارد.`;
  const response = await fetch(
    new URL(`/api/inbox/channel/${conversation.id}`, base),
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie,
        origin: base.origin,
      },
      body: JSON.stringify({ text, idempotencyKey }),
    }
  );
  const body = await response.json().catch(() => ({}));
  assert.equal(
    response.status,
    201,
    `${channel} send failed: HTTP ${response.status} ${JSON.stringify(body)}. Stopping; no further channels will be attempted.`
  );
  assert.equal(body.deliveryStatus, "sent", `${channel} was not confirmed as sent: ${JSON.stringify(body)}`);
  console.log(JSON.stringify({ channel, status: response.status, deliveryStatus: body.deliveryStatus, messageId: body.messageId }));
}

console.log("All three Preview channel smoke messages were confirmed sent.");
