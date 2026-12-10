import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const baseUrl = "https://telegram-bot-saas-cloudflare-preview.afshin-mohammadee.workers.dev";
const email = process.env.PREVIEW_OWNER_EMAIL;
const password = process.env.PREVIEW_OWNER_PASSWORD;
if (!email || !password) throw new Error("Preview owner credentials are not configured.");

const conversations = [
  { channel: "telegram", id: "70690967-3d56-41be-a804-5665b1dd3d29" },
  { channel: "bale", id: "26c9ac9b-841f-492b-97b2-fd6587b03769" },
  { channel: "rubika", id: "cc914fef-2fe8-45b5-966e-52d042e2e94e" },
];
const base = new URL(baseUrl);

async function signIn() {
  const response = await fetch(new URL("/api/auth/sign-in/email", base), {
    method: "POST",
    headers: { "content-type": "application/json", origin: base.origin },
    body: JSON.stringify({ email, password, rememberMe: true }),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `Preview owner sign-in failed: HTTP ${response.status} ${JSON.stringify(body)}`);
  const cookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const cookie = cookies.flatMap(value => value.split(/,(?=\\s*[^;,\\s]+=)/g))
    .map(value => value.split(";")[0].trim()).filter(Boolean).join("; ");
  assert.ok(cookie, "No Preview owner session cookie was returned.");
  return cookie;
}

async function api(path, cookie, options = {}) {
  return fetch(new URL(path, base), {
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      cookie,
      origin: base.origin,
      ...options.headers,
    },
  });
}

const cookie = await signIn();
const inboxResponse = await api("/api/inbox", cookie);
const inbox = await inboxResponse.json().catch(() => ({}));
assert.equal(inboxResponse.status, 200, `Inbox access failed: ${JSON.stringify(inbox)}`);
assert.equal(inbox.canReply, true, "Preview owner cannot reply.");
assert.equal(inbox.canAssign, true, "Preview owner cannot restore AI state through Inbox controls.");

for (const item of conversations) {
  const response = await api(`/api/inbox/channel/${item.id}`, cookie);
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `${item.channel}: conversation lookup failed: ${JSON.stringify(body)}`);
  assert.equal(body.conversation?.ai_paused, false, `${item.channel}: AI was not initially active; refusing to send.`);
  assert.equal(body.conversation?.assignee_id, null, `${item.channel}: assignment changed; refusing to send.`);
  assert.equal(body.conversation?.status, "open", `${item.channel}: conversation is not open; refusing to send.`);
}

const results = [];
let failure = null;
try {
  for (const item of conversations) {
    const stamp = new Date().toISOString();
    const text = `پیام آزمایشی ربات بیمه | ${item.channel} | ${stamp} — این پیام برای بررسی اتصال ارسال شده است.`;
    const response = await api(`/api/inbox/channel/${item.id}`, cookie, {
      method: "POST",
      body: JSON.stringify({ text, idempotencyKey: randomUUID().replaceAll("-", "_") }),
    });
    const body = await response.json().catch(() => ({}));
    if (response.status !== 201 || body.deliveryStatus !== "sent") {
      throw new Error(`${item.channel}: send failed with HTTP ${response.status}: ${JSON.stringify(body)}`);
    }
    results.push({ channel: item.channel, messageId: body.messageId, deliveryStatus: body.deliveryStatus });
    console.log(`SENT ${item.channel}: messageId=${body.messageId}`);
  }
} catch (error) {
  failure = error;
} finally {
  for (const item of conversations) {
    const restore = await api(`/api/inbox/channel/${item.id}`, cookie, {
      method: "PATCH",
      body: JSON.stringify({ assigneeId: null }),
    });
    const body = await restore.json().catch(() => ({}));
    if (restore.status !== 200 || body.success !== true) {
      failure = new Error(`AI state restoration failed for ${item.channel}: HTTP ${restore.status} ${JSON.stringify(body)}`);
      console.error(failure.message);
      continue;
    }
    const verify = await api(`/api/inbox/channel/${item.id}`, cookie);
    const state = await verify.json().catch(() => ({}));
    if (verify.status !== 200 || state.conversation?.ai_paused !== false || state.conversation?.assignee_id !== null) {
      failure = new Error(`AI/assignment verification failed for ${item.channel}: ${JSON.stringify(state.conversation || state)}`);
      console.error(failure.message);
    } else {
      console.log(`RESTORED ${item.channel}: ai_paused=false, assignee=null`);
    }
  }
}

if (failure) {
  console.error(failure instanceof Error ? failure.message : String(failure));
  process.exitCode = 1;
} else {
  console.log("All three Preview test messages were accepted and AI state was restored.");
  console.log(JSON.stringify(results));
}
