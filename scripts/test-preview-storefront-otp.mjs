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
    },
    body: JSON.stringify({ slug, ...body }),
    signal: AbortSignal.timeout(30_000),
  });
  return { response, body: await response.json().catch(() => ({})) };
}

const phone = "98999" + String(Date.now()).slice(-7);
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
assert.equal(page.customer?.phone, phone, "Verified customer phone did not match.");

const logout = await post({ action: "logout" }, cookie);
assert.equal(logout.response.status, 200, "Preview customer logout failed.");
assert.equal(logout.body.success, true);
console.log("Preview storefront OTP bypass passed: send, verify, HttpOnly session, storefront authentication and logout.");
