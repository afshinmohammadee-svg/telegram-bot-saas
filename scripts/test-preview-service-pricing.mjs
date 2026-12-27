import assert from "node:assert/strict";

const base = new URL(process.env.PREVIEW_BASE_URL || "");
const requestedSlug = process.env.PREVIEW_BOOKING_SLUG || "";
const email = process.env.PREVIEW_OWNER_EMAIL || "";
const password = process.env.PREVIEW_OWNER_PASSWORD || "";
assert.ok(base.hostname.includes("cloudflare-preview") && base.hostname.endsWith(".workers.dev"), "Safety check: pricing test is Preview-only.");
assert.ok(requestedSlug && email && password, "Set PREVIEW_BOOKING_SLUG, PREVIEW_OWNER_EMAIL and PREVIEW_OWNER_PASSWORD.");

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

async function request(path, options = {}, requestCookie = cookie) {
  const response = await fetch(new URL(path, base), {
    method: options.method || "GET",
    headers: {
      cookie: requestCookie,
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

// Resolve the actual owner workspace instead of assuming a fixed workspace UUID.
// The booking acceptance test uses this same owner/workspace selection contract.
const workspaceList = await request("/api/workspaces");
assert.equal(workspaceList.status, 200, "Owner workspace selector API failed: " + JSON.stringify(workspaceList.body));
const workspaces = workspaceList.body.workspaces || [];
const ownerWorkspace = workspaces.find(workspace => workspace.slug === requestedSlug && workspace.has_bot && workspace.is_owner)
  || workspaces.find(workspace => workspace.has_bot && workspace.is_owner && workspace.template_key === "beauty")
  || workspaces.find(workspace => workspace.has_bot && workspace.is_owner)
  || workspaces.find(workspace => workspace.has_bot);
assert.ok(ownerWorkspace?.id && ownerWorkspace?.slug, "Preview owner has no accessible workspace with a bot: " + JSON.stringify(workspaces));
const ownerCookie = cookie + "; hirapp_workspace=" + ownerWorkspace.id;
const slug = ownerWorkspace.slug;

async function ownerApi(path, options = {}) {
  return request(path, options, ownerCookie);
}

const initial = await ownerApi("/api/business-data");
assert.equal(initial.status, 200, "Could not read Preview business data: " + JSON.stringify(initial.body));
assert.equal(initial.body.canManage, true, "Pricing acceptance requires the Preview Workspace owner.");
const original = structuredClone(initial.body.businessData);
const changed = structuredClone(original);
changed.catalogItems = Array.isArray(changed.catalogItems) ? changed.catalogItems : [];

try {
  // Prefer an existing priced service. If this owner workspace has no
  // catalog fixture (the booking test restores its baseline), create a
  // clearly synthetic service for this isolated acceptance test.
  let service = changed.catalogItems.find(item =>
    item.type === "service" &&
    Number(String(item.price || "").replace(/[^0-9]/g, "")) > 0
  );
  if (!service) {
    service = {
      id: "qa-price-from-acceptance",
      name: "خدمت آزمایشی قیمت از",
      type: "service",
      description: "Temporary automated Preview pricing acceptance fixture",
      price: "125000",
      priceUnit: "تومان",
      available: true,
      duration: "30",
      capacity: "1",
      category: "QA",
      categoryId: "",
      subcategory: "",
      image: "",
      colors: [],
      resourceIds: [],
    };
    changed.catalogItems.push(service);
  }
  const serviceId = service.id;
  service.priceFrom = true;
  const saved = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: changed } });
  assert.equal(saved.status, 200, "Could not enable starting-price mode: " + JSON.stringify(saved.body));

  const storefront = await ownerApi("/api/storefront?slug=" + encodeURIComponent(slug));
  assert.equal(storefront.status, 200, "Could not load the public Preview storefront: " + JSON.stringify(storefront.body));
  const publicService = storefront.body.catalog?.find(item => item.id === serviceId && item.type === "service");
  assert.ok(publicService, "The selected Preview service is not visible in the public catalog.");
  assert.equal(publicService.priceFrom, true, "Starting-price metadata did not reach the public storefront.");
  console.log("Preview service starting-price acceptance passed: editor setting persisted and public catalog exposes priceFrom=true.");
} finally {
  const restored = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: original } });
  assert.equal(restored.status, 200, "Could not restore original Preview business data after pricing test: " + JSON.stringify(restored.body));
}
