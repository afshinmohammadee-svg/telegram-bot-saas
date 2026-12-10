import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const baseUrl = process.env.PREVIEW_BASE_URL;
const email = process.env.PREVIEW_OWNER_EMAIL;
const password = process.env.PREVIEW_OWNER_PASSWORD;
if (!baseUrl || !email || !password) throw new Error("Missing Preview owner credentials.");

const base = new URL(baseUrl);
if (base.protocol !== "https:" || !base.hostname.includes("cloudflare-preview") || !base.hostname.endsWith(".workers.dev")) {
  throw new Error("Safety check: live channel smoke test is restricted to the Cloudflare Preview Worker.");
}

const signIn = await fetch(new URL("/api/auth/sign-in/email", base), {
  method: "POST",
  headers: { "content-type": "application/json", origin: base.origin },
  body: JSON.stringify({ email, password, rememberMe: true }),
});
const signInBody = await signIn.json().catch(() => ({}));
assert.equal(signIn.status, 200, `Owner sign-in failed: HTTP ${signIn.status} ${JSON.stringify(signInBody)}`);
const setCookies = typeof signIn.headers.getSetCookie === "function"
  ? signIn.headers.getSetCookie()
  : [signIn.headers.get("set-cookie")].filter(Boolean);
const cookie = setCookies.flatMap(value => value.split(/,(?=\\s*[^;,\\s]+=)/g))
  .map(value => value.split(";")[0].trim()).filter(Boolean).join("; ");
assert.ok(cookie, "No owner session cookie returned.");

const inboxResponse = await fetch(new URL("/api/inbox", base), {
  headers: { cookie, origin: base.origin },
});
const inbox = await inboxResponse.json();
assert.equal(inboxResponse.status, 200, `Inbox read failed: ${JSON.stringify(inbox)}`);
assert.equal(inbox.canReply, true, "Preview owner does not have inbox.reply.");

const expectedChannels = ["telegram", "bale", "rubika"];
const conversations = inbox.conversations.filter(item => item.kind === "channel");
const results = [];
for (const channel of expectedChannels) {
  const target = conversations
    .filter(item => item.channel === channel)
    .sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0))[0];
  assert.ok(target, `No existing test conversation found for ${channel}; no message sent to that channel.`);

  const idempotencyKey = `live-smoke-${channel}-${randomUUID().replace(/-/g, "")}`;
  const text = `پیام آزمایشی تلگرام‌یار؛ تست ارسال زنده ${channel}؛ ${new Date().toISOString()}`;
  const response = await fetch(new URL(`/api/inbox/channel/${target.id}`, base), {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: base.origin },
    body: JSON.stringify({ text, idempotencyKey }),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 201, `${channel} delivery failed: HTTP ${response.status} ${JSON.stringify(body)}`);
  assert.equal(body.deliveryStatus, "sent", `${channel} provider did not confirm delivery: ${JSON.stringify(body)}`);
  results.push({ channel, customer: target.customer, messageId: body.messageId, deliveryStatus: body.deliveryStatus });
}
console.log(JSON.stringify({ liveChannelSmokeTest: "passed", results }, null, 2));
