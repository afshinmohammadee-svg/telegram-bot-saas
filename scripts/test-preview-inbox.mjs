// Authenticated checks run in the cloudflare-preview GitHub Environment when credentials are configured.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const baseUrl = process.env.PREVIEW_BASE_URL;
const ownerEmail = process.env.PREVIEW_OWNER_EMAIL;
const ownerPassword = process.env.PREVIEW_OWNER_PASSWORD;
const operatorEmail = process.env.PREVIEW_OPERATOR_EMAIL;
const operatorPassword = process.env.PREVIEW_OPERATOR_PASSWORD;
const operatorCanReply = process.env.PREVIEW_OPERATOR_CAN_REPLY === "true";
const operatorCanAssign = process.env.PREVIEW_OPERATOR_CAN_ASSIGN === "true";

if (!baseUrl || !ownerEmail || !ownerPassword || !operatorEmail || !operatorPassword) {
  throw new Error("Set PREVIEW_BASE_URL, PREVIEW_OWNER_EMAIL/PASSWORD and PREVIEW_OPERATOR_EMAIL/PASSWORD.");
}

const base = new URL(baseUrl);
if (base.protocol !== "https:" || !base.hostname.includes("cloudflare-preview") || !base.hostname.endsWith(".workers.dev")) {
  throw new Error("Safety check: PREVIEW_BASE_URL must point to the Cloudflare Preview Worker, never Production.");
}

async function signIn(email, password) {
  const response = await fetch(new URL("/api/auth/sign-in/email", base), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: base.origin,
    },
    body: JSON.stringify({ email, password, rememberMe: true }),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `Sign-in failed for ${email}: HTTP ${response.status} ${JSON.stringify(body)}`);

  let setCookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const cookie = setCookies
    .flatMap(value => value.split(/,(?=\\s*[^;,\\s]+=)/g))
    .map(value => value.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
  assert.ok(cookie, `No session cookie returned for ${email}`);
  return cookie;
}

async function api(path, cookie, options = {}) {
  return fetch(new URL(path, base), {
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      origin: base.origin,
      ...options.headers,
    },
  });
}

async function expectStatus(response, expected, label) {
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, expected, `${label}: expected HTTP ${expected}, received ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

const unauthenticated = await api("/api/inbox");
await expectStatus(unauthenticated, 401, "Unauthenticated Inbox access");

const ownerCookie = await signIn(ownerEmail, ownerPassword);
const ownerInbox = await expectStatus(await api("/api/inbox", ownerCookie), 200, "Owner Inbox access");
assert.equal(ownerInbox.canReply, true, "Owner must be allowed to reply");
assert.equal(ownerInbox.canAssign, true, "Owner must be allowed to assign conversations");

const ownerAiSettings = await expectStatus(await api("/api/ai/settings", ownerCookie), 200, "Owner AI settings access");
assert.equal(ownerAiSettings.canManage, true, "Owner must be allowed to manage AI settings");
for (const field of ["prompt_tokens", "completion_tokens", "model_requests", "handoffs"]) {
  assert.ok(Number.isFinite(Number(ownerAiSettings.usage?.[field])), `AI usage field ${field} must be available to the owner`);
}

const missingId = randomUUID();
const ownerNote = await api(`/api/inbox/channel/${missingId}`, ownerCookie, {
  method: "POST",
  body: JSON.stringify({ action: "note", text: "Preview permission smoke test" }),
});
await expectStatus(ownerNote, 404, "Owner note permission (nonexistent conversation; no data is written)");

const ownerLegacyReply = await api(`/api/inbox/legacy/${missingId}`, ownerCookie, {
  method: "POST",
  body: JSON.stringify({ text: "Preview legacy reply permission test", idempotencyKey: "preview_" + randomUUID().replace(/-/g, "") }),
});
await expectStatus(ownerLegacyReply, 404, "Owner legacy Telegram reply permission (nonexistent conversation; no data is written)");

const ownerAssign = await api(`/api/inbox/channel/${missingId}`, ownerCookie, {
  method: "PATCH",
  body: JSON.stringify({ status: "closed" }),
});
await expectStatus(ownerAssign, 404, "Owner assignment permission (nonexistent conversation; no data is written)");

const operatorCookie = await signIn(operatorEmail, operatorPassword);
const operatorInbox = await expectStatus(await api("/api/inbox", operatorCookie), 200, "Operator Inbox access");
assert.equal(operatorInbox.workspaceRole, "operator", "Second account must be a Workspace operator");
assert.equal(operatorInbox.canReply, operatorCanReply, "Operator reply permission does not match expected configuration");
assert.equal(operatorInbox.canAssign, operatorCanAssign, "Operator assignment permission does not match expected configuration");

const operatorAiSettings = await expectStatus(await api("/api/ai/settings", operatorCookie), 200, "Operator AI settings access");
assert.equal(operatorAiSettings.canManage, false, "Operator must not manage AI settings");
assert.equal(operatorAiSettings.usage, null, "AI usage analytics must remain owner-only");

const operatorNote = await api(`/api/inbox/channel/${missingId}`, operatorCookie, {
  method: "POST",
  body: JSON.stringify({ action: "note", text: "Permission smoke test" }),
});
await expectStatus(operatorNote, operatorCanReply ? 404 : 403, "Operator reply permission");

const operatorLegacyReply = await api(`/api/inbox/legacy/${missingId}`, operatorCookie, {
  method: "POST",
  body: JSON.stringify({ text: "Preview legacy reply permission test", idempotencyKey: "preview_" + randomUUID().replace(/-/g, "") }),
});
await expectStatus(operatorLegacyReply, operatorCanReply ? 404 : 403, "Operator legacy Telegram reply permission");

const operatorAssign = await api(`/api/inbox/channel/${missingId}`, operatorCookie, {
  method: "PATCH",
  body: JSON.stringify({ status: "closed" }),
});
await expectStatus(operatorAssign, operatorCanAssign ? 404 : 403, "Operator assignment permission");

console.log("Preview Inbox permission smoke tests passed (no customer messages or records were changed).");
