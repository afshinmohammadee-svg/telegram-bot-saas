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
  let response;
  let body = {};
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      response = await fetch(new URL("/api/auth/sign-in/email", base), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: base.origin,
        },
        body: JSON.stringify({ email, password, rememberMe: true }),
        signal: AbortSignal.timeout(30_000),
      });
      body = await response.json().catch(() => ({}));
      if (response.status === 200 || ![502, 503, 504].includes(response.status) || attempt === 3) break;
      lastError = new Error("Transient sign-in response: HTTP " + response.status + " " + JSON.stringify(body));
    } catch (error) {
      lastError = error;
      if (attempt === 3) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
  }
  assert.equal(response?.status, 200, `Sign-in failed for ${email}: HTTP ${response?.status || "no response"} ${JSON.stringify(body)}${lastError ? " (" + lastError.message + ")" : ""}`);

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

async function apiRetryTransient(path, cookie, options = {}, attempts = 3) {
  let response;
  for (let attempt = 0; attempt < attempts; attempt++) {
    response = await api(path, cookie, options);
    if (response.status !== 503 || attempt === attempts - 1) return response;
    await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
  }
  return response;
}

async function expectStatus(response, expected, label) {
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, expected, `${label}: expected HTTP ${expected}, received ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

const unauthenticatedNotifications = await api("/api/notifications");
await expectStatus(unauthenticatedNotifications, 401, "Unauthenticated notifications access");
await expectStatus(await api("/api/notifications", null, {
  method: "POST",
  body: JSON.stringify({ id: randomUUID(), action: "read" }),
}), 401, "Unauthenticated notification action");
const unauthenticated = await api("/api/inbox");
await expectStatus(unauthenticated, 401, "Unauthenticated Inbox access");

await expectStatus(await api("/api/admin/db-metrics"), 401, "Unauthenticated database metrics access");
const ownerCookie = await signIn(ownerEmail, ownerPassword);
await expectStatus(await api("/api/admin/db-metrics", ownerCookie), 403, "Workspace owner database metrics access");
const ownerOverview = await expectStatus(await api("/api/overview", ownerCookie), 200, "Owner dashboard overview");
assert.ok(ownerOverview.counts && Array.isArray(ownerOverview.conversations) && Array.isArray(ownerOverview.customers) && Array.isArray(ownerOverview.requests), "Dashboard overview must return its consolidated datasets");
const ownerNotifications = await expectStatus(await api("/api/notifications", ownerCookie), 200, "Owner in-app notifications access");
assert.ok(Array.isArray(ownerNotifications.notifications), "Owner notifications must be returned as an array");
for (const notification of ownerNotifications.notifications) {
  for (const field of ["read_at", "completed_at", "dismissed_at", "lead_id"]) {
    assert.ok(Object.hasOwn(notification, field), "CRM reminder must expose " + field);
  }
}
await expectStatus(await api("/api/notifications", ownerCookie, {
  method: "POST",
  body: JSON.stringify({ id: missingId, action: "retry" }),
}), 400, "Owner invalid notification action");
await expectStatus(await api("/api/notifications", ownerCookie, {
  method: "POST",
  body: JSON.stringify({ id: missingId, action: "read" }),
}), 404, "Owner read of nonexistent notification");
await expectStatus(await api("/api/notifications", ownerCookie, {
  method: "POST",
  body: JSON.stringify({ id: missingId, action: "done" }),
}), 404, "Owner completion of nonexistent notification");
const ownerInbox = await expectStatus(await api("/api/inbox", ownerCookie), 200, "Owner Inbox access");
assert.equal(ownerInbox.canReply, true, "Owner must be allowed to reply");
assert.equal(ownerInbox.canAssign, true, "Owner must be allowed to assign conversations");
assert.equal(ownerInbox.canReadCrm, true, "Owner must be allowed to read CRM profiles");
assert.ok(ownerInbox.conversations.every(item => Object.hasOwn(item, "crm_lead_id")), "Inbox rows must expose an explicit CRM link field");

const ownerHandoffs = await expectStatus(await api("/api/inbox?handoff=1", ownerCookie), 200, "Owner handoff queue access");
assert.ok(ownerHandoffs.conversations.every(item =>
  item.kind === "channel" && item.status === "pending" && Boolean(item.handoff_requested_at)
), "Handoff queue must contain only pending channel conversations with a handoff timestamp");

for (const item of ownerInbox.conversations) {
  if (item.crm_lead_id) {
    assert.ok(["new", "contacted", "qualified", "proposal", "won", "lost"].includes(item.crm_stage), "Linked CRM profile must expose a valid sales stage");
  }
}
if (ownerInbox.conversations.length) {
  const latest = ownerInbox.conversations[0];
  const detail = await expectStatus(await api(`/api/inbox/${latest.kind}/${latest.id}`, ownerCookie), 200, "Owner latest conversation history");
  assert.ok(Array.isArray(detail.messages), "Inbox detail must return message history");
  assert.ok(detail.messages.every(message => Object.hasOwn(message, "idempotency_key")), "Message history must expose idempotency keys for safe retry");
  if (latest.crm_lead_id) {
    assert.equal(detail.conversation.crm_lead_id, latest.crm_lead_id, "Conversation detail must retain the same CRM profile link");
  }
}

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
const operatorNotifications = await expectStatus(await api("/api/notifications", operatorCookie), 200, "Operator in-app notifications access");
assert.ok(Array.isArray(operatorNotifications.notifications), "Operator notifications must be returned as an array");
await expectStatus(await api("/api/notifications", operatorCookie, {
  method: "POST",
  body: JSON.stringify({ id: missingId, action: "retry" }),
}), 400, "Operator invalid notification action");
await expectStatus(await api("/api/notifications", operatorCookie, {
  method: "POST",
  body: JSON.stringify({ id: missingId, action: "read" }),
}), 404, "Operator read of nonexistent notification");
for (const notification of ownerNotifications.notifications) {
  await expectStatus(await api("/api/notifications", operatorCookie, {
    method: "POST",
    body: JSON.stringify({ id: notification.id, action: "done" }),
  }), 404, "Operator must not resolve another user's notification");
}
const operatorInbox = await expectStatus(await api("/api/inbox", operatorCookie), 200, "Operator Inbox access");
assert.equal(operatorInbox.workspaceRole, "operator", "Second account must be a Workspace operator");
assert.equal(operatorInbox.canReply, operatorCanReply, "Operator reply permission does not match expected configuration");
assert.equal(operatorInbox.canAssign, operatorCanAssign, "Operator assignment permission does not match expected configuration");
assert.equal(operatorInbox.canReadCrm, true, "Read-only operator CRM read permission must be reflected in Inbox");
assert.ok(operatorInbox.conversations.every(item => Object.hasOwn(item, "crm_lead_id")), "Operator Inbox rows must include a CRM link field");

const operatorHandoffs = await expectStatus(await api("/api/inbox?handoff=1", operatorCookie), 200, "Operator handoff queue access");
assert.ok(operatorHandoffs.conversations.every(item =>
  item.kind === "channel" && item.status === "pending" && Boolean(item.handoff_requested_at)
), "Operator handoff queue must contain only pending channel conversations with a handoff timestamp");


const operatorAiSettings = await expectStatus(await api("/api/ai/settings", operatorCookie), 200, "Operator AI settings access");
assert.equal(operatorAiSettings.canManage, false, "Operator must not manage AI settings");
assert.equal(operatorAiSettings.usage, null, "AI usage analytics must remain owner-only");
assert.equal(operatorAiSettings.settings?.system_prompt, "", "Private AI system instructions must remain owner-only");

const operatorBots = await expectStatus(await api("/api/bots", operatorCookie), 200, "Read-only operator bot access");
assert.equal(operatorBots.canManage, false, "Operator must not manage bots");
const operatorIntegrations = await expectStatus(await api("/api/integrations", operatorCookie), 200, "Read-only operator integrations access");
assert.equal(operatorIntegrations.canManage, false, "Operator must not manage channel connections");
const operatorBusinessData = await expectStatus(await apiRetryTransient("/api/business-data", operatorCookie), 200, "Read-only operator business data access");
assert.equal(operatorBusinessData.canManage, false, "Operator must not edit business data");
const operatorBusinessModules = await expectStatus(await api("/api/business-modules", operatorCookie), 200, "Read-only operator business module access");
assert.equal(operatorBusinessModules.canManage, false, "Operator must not edit business modules");
const operatorStorefrontRequests = await expectStatus(await api("/api/storefront/requests", operatorCookie), 200, "Read-only operator storefront requests access");
assert.equal(operatorStorefrontRequests.canManage, false, "Operator must not manage storefront requests");

const ownerOnlyActions = [
  ["/api/business-team", {}, "Operator must not read the owner-only team directory"],
  ["/api/setup-progress", {}, "Operator must not read owner-only setup progress"],
  ["/api/admin/stats", {}, "Workspace owner must not access super-admin statistics"],
  ["/api/integrations", { method: "POST", body: JSON.stringify({ channel: "telegram", token: "not-a-real-token" }) }, "Operator must not connect channels"],
  ["/api/ai/settings", { method: "PUT", body: JSON.stringify({ enabled: true }) }, "Operator must not change AI settings"],
  ["/api/business-data", { method: "PUT", body: JSON.stringify({ businessData: {} }) }, "Operator must not change business data"],
  ["/api/business-modules", { method: "PUT", body: JSON.stringify({ templateKey: "general", module: {} }) }, "Operator must not change business modules"],
  ["/api/bots", { method: "POST", body: JSON.stringify({}) }, "Operator must not create bots"],
  ["/api/business-team", { method: "POST", body: JSON.stringify({}) }, "Operator must not create team members"],
  ["/api/customer-portal", { method: "POST", body: JSON.stringify({ leadId: missingId }) }, "Operator must not create customer portal links"],
  ["/api/storefront/requests", { method: "PUT", body: JSON.stringify({ id: missingId, status: "confirmed" }) }, "Read-only operator must not update storefront requests"],
];
for (const [path, options, label] of ownerOnlyActions) {
  // Operator integration POST is rejected before request-body processing or side effects;
  // retry only this authorization probe when Neon briefly returns 503.
  const response = path === "/api/integrations" && options.method === "POST"
    ? await apiRetryTransient(path, operatorCookie, options)
    : await api(path, operatorCookie, options);
  await expectStatus(response, 403, label);
}

// Read-only business permissions must work without attempting writes under the hood.
const operatorCrm = await expectStatus(await api("/api/crm/leads", operatorCookie), 200, "Read-only operator CRM access");
assert.equal(operatorCrm.canManage, false, "Read-only operator must not manage CRM records");
const operatorCrmWrite = await api("/api/crm/leads", operatorCookie, {
  method: "PUT",
  body: JSON.stringify({ id: missingId, stage: "contacted", notes: "Permission smoke test" }),
});
await expectStatus(operatorCrmWrite, 403, "Read-only operator CRM write denial");

const operatorOrders = await expectStatus(await api("/api/business-orders", operatorCookie), 200, "Read-only operator orders access");
assert.equal(operatorOrders.canManage, false, "Read-only operator must not manage orders");
assert.equal(operatorOrders.canCreate, false, "Read-only operator must not create orders");
const operatorOrderCreate = await api("/api/business-orders", operatorCookie, {
  method: "POST",
  body: JSON.stringify({ customerName: "Permission test", channel: "manual", items: [{ name: "Test", quantity: 1, unitPrice: 1 }] }),
});
await expectStatus(operatorOrderCreate, 403, "Read-only operator order creation denial");

const operatorReservations = await expectStatus(await api("/api/business-reservations", operatorCookie), 200, "Read-only operator reservations access");
assert.equal(operatorReservations.canManage, false, "Read-only operator must not manage reservations");
assert.ok(operatorReservations.weeklyReport, "Read-only operator must be able to read the weekly reservation report.");
for (const field of ["total", "pending", "confirmed", "cancelled", "completed", "bookedMinutes"]) {
  assert.ok(Number.isFinite(Number(operatorReservations.weeklyReport[field])), "Operator weekly report field is missing: " + field);
}
const operatorReservationUpdate = await api("/api/business-reservations", operatorCookie, {
  method: "PUT",
  body: JSON.stringify({ id: missingId, status: "confirmed" }),
});
await expectStatus(operatorReservationUpdate, 403, "Read-only operator reservation update denial");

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
