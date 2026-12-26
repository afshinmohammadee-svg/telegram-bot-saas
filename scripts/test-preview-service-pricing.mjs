import assert from "node:assert/strict";

const base = new URL(process.env.PREVIEW_BASE_URL || "");
const slug = process.env.PREVIEW_BOOKING_SLUG || "";
const email = process.env.PREVIEW_OWNER_EMAIL || "";
const password = process.env.PREVIEW_OWNER_PASSWORD || "";
assert.ok(base.hostname.includes("cloudflare-preview") && base.hostname.endsWith(".workers.dev"), "Safety check: pricing test is Preview-only.");
assert.ok(slug && email && password, "Set PREVIEW_BOOKING_SLUG, PREVIEW_OWNER_EMAIL and PREVIEW_OWNER_PASSWORD.");

const signIn = await fetch(new URL("/api/auth/sign-in/email", base), {
  method: "POST",
  headers: { "content-type": "application/json", origin: base.origin },
  body: JSON.stringify({ email, password, rememberMe: true }),
  signal: AbortSignal.timeout(60000),
});
const signInBody = await signIn.json().catch(() => ({}));
assert.equal(signIn.status, 200, "Preview owner sign-in failed: " + JSON.stringify(signInBody));
const setCookies = typeof signIn.headers.getSetCookie === "function" ? signIn.headers.getSetCookie() : [signIn.headers.get("set-cookie")].filter(Boolean);
const cookie = setCookies.flatMap(value => value.split(/,(?=\s*[^;,\s]+=)/g)).map(value => value.split(";")[0].trim()).filter(Boolean).join("; ");
assert.ok(cookie, "Preview owner session cookie was not returned.");
const ownerCookie = cookie + "; hirapp_workspace=5de910c0-237c-4330-a4c6-aade3f07d580";

async function ownerApi(path, options = {}) {
  const response = await fetch(new URL(path, base), {
    method: options.method || "GET",
    headers: {
      cookie: ownerCookie,
      origin: base.origin,
      "x-preview-test-no-notifications": "1",
      ...(options.body ? { "content-type": "application/json" } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    signal: AbortSignal.timeout(60000),
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

const initial = await ownerApi("/api/business-data");
assert.equal(initial.status, 200, "Could not read Preview business data.");
assert.equal(initial.body.canManage, true, "Pricing acceptance requires the Preview Workspace owner.");
const original = structuredClone(initial.body.businessData);
const changed = structuredClone(original);
const service = changed.catalogItems?.find(item => item.id === "qa-haircut" && item.type === "service");
assert.ok(service, "The isolated Preview pricing fixture qa-haircut is missing.");
assert.ok(Number(String(service.price || "").replace(/[^0-9]/g, "")) > 0, "The Preview pricing fixture needs a positive base price.");

try {
  service.priceFrom = true;
  const saved = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: changed } });
  assert.equal(saved.status, 200, "Could not enable starting-price mode: " + JSON.stringify(saved.body));

  const storefront = await ownerApi("/api/storefront?slug=" + encodeURIComponent(slug));
  assert.equal(storefront.status, 200, "Could not load the public Preview storefront.");
  const publicService = storefront.body.catalog?.find(item => item.id === "qa-haircut" && item.type === "service");
  assert.ok(publicService, "The QA service is not visible in the public catalog.");
  assert.equal(publicService.priceFrom, true, "Starting-price metadata did not reach the public storefront.");
  console.log("Preview service starting-price acceptance passed: editor setting persisted and public catalog exposes priceFrom=true.");
} finally {
  const restored = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: original } });
  assert.equal(restored.status, 200, "Could not restore original Preview business data after pricing test.");
}
