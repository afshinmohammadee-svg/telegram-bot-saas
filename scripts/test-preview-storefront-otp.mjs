import assert from "node:assert/strict";

const baseUrl = process.env.PREVIEW_BASE_URL;
const slug = process.env.PREVIEW_BOOKING_SLUG;
if (!baseUrl || !slug) throw new Error("Set PREVIEW_BASE_URL and PREVIEW_BOOKING_SLUG.");

const base = new URL(baseUrl);
if (base.protocol !== "https:" || !base.hostname.includes("cloudflare-preview") || !base.hostname.endsWith(".workers.dev")) {
  throw new Error("Safety check: storefront OTP tests may run only against the Cloudflare Preview Worker.");
}

async function post(body, cookie) {
  const response = await fetch(new URL("/api/storefront", base), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: base.origin,
      ...(cookie ? { cookie } : {}),
      "x-preview-test-no-notifications": "1",
      "x-preview-test-otp-bypass": "1",
    },
    body: JSON.stringify({ slug, ...body }),
    signal: AbortSignal.timeout(30_000),
  });
  return { response, body: await response.json().catch(() => ({})) };
}

const phone = "9890000000" + String(Date.now()).slice(-2);
const customerName = "Preview OTP QA";
const sent = await post({ action: "send_otp", customerName, customerPhone: phone });
assert.equal(sent.response.status, 200, "Preview OTP request failed: " + JSON.stringify(sent.body));
assert.equal(sent.body.previewOnly, true, "OTP bypass must identify itself as Preview-only.");
assert.match(String(sent.body.previewCode || ""), /^\d{6}$/, "Preview must return a six-digit test code.");

const verified = await post({ action: "verify_otp", customerName, customerPhone: phone, code: sent.body.previewCode });
assert.equal(verified.response.status, 200, "Preview OTP verification failed: " + JSON.stringify(verified.body));
assert.equal(verified.body.success, true);
const setCookie = verified.response.headers.get("set-cookie") || "";
const cookie = setCookie.split(";")[0];
assert.match(cookie, /^storefront_customer=.+$/, "Customer session cookie was not created.");

const pageResponse = await fetch(new URL("/api/storefront?slug=" + encodeURIComponent(slug), base), {
  headers: { cookie, origin: base.origin },
  signal: AbortSignal.timeout(30_000),
});
const page = await pageResponse.json().catch(() => ({}));
assert.equal(pageResponse.status, 200, "Storefront page did not accept the new customer session.");
assert.equal(page.customer?.authenticated, true, "Verified customer session was not recognized.");
assert.equal(page.customer?.phone, "0" + phone.slice(-10), "Verified customer phone was not normalized to the local format.");

const storefrontResponse = await fetch(new URL("/s/" + slug, base), {
  headers: { accept: "text/html" },
  signal: AbortSignal.timeout(30_000),
});
assert.equal(storefrontResponse.status, 200, "Direct public storefront route must load: HTTP " + storefrontResponse.status);
assert.match(storefrontResponse.headers.get("content-type") || "", /text\/html/i, "Public storefront route must return the app document.");
assert.match(storefrontResponse.headers.get("cache-control") || "", /no-store/i, "SPA document must not be cached so visitors receive the latest calendar and theme.");
const storefrontHtml = await storefrontResponse.text();
assert.match(storefrontHtml, /id=["']root["']/, "Public storefront app root is missing.");
assert.ok((page.catalog || []).filter(item => item.type === "service" && item.available !== false).length >= 2,
  "Public storefront must expose more than one active service.");

const service = page.catalog?.find(item => item.type === "service" && item.id);
assert.ok(service, "Preview storefront must expose at least one active bookable service.");
const tehranParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
}).formatToParts(new Date());
const datePart = key => Number(tehranParts.find(part => part.type === key)?.value || 0);
const availabilityDate = new Date(Date.UTC(datePart("year"), datePart("month") - 1, datePart("day") + 2, 12)).toISOString().slice(0, 10);
const slotsUrl = new URL("/api/storefront", base);
slotsUrl.search = new URLSearchParams({ slug, action: "slots", itemId: service.id, date: availabilityDate }).toString();
const slotsResponse = await fetch(slotsUrl, {
  headers: { cookie, origin: base.origin },
  signal: AbortSignal.timeout(30_000),
});
const slotsBody = await slotsResponse.json().catch(() => ({}));
assert.equal(slotsResponse.status, 200, "Preview availability endpoint failed: " + JSON.stringify(slotsBody));
assert.ok(Array.isArray(slotsBody.slots) && slotsBody.slots.length > 0,
  "At least one future free slot must be returned for the active Preview service.");

const logout = await post({ action: "logout" }, cookie);
assert.equal(logout.response.status, 200, "Preview customer logout failed.");
assert.equal(logout.body.success, true);
console.log("Preview storefront booking smoke passed: OTP session, active service, future availability slots and logout; no booking or external notification was created.");
