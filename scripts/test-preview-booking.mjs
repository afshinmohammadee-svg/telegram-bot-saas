import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const baseUrl = process.env.PREVIEW_BASE_URL;
const slug = process.env.PREVIEW_BOOKING_SLUG;
const sessionToken = process.env.PREVIEW_BOOKING_SESSION_TOKEN;

if (!baseUrl || !slug || !sessionToken) {
  throw new Error("Set PREVIEW_BASE_URL, PREVIEW_BOOKING_SLUG and PREVIEW_BOOKING_SESSION_TOKEN.");
}

const base = new URL(baseUrl);
if (base.protocol !== "https:" || !base.hostname.includes("cloudflare-preview") || !base.hostname.endsWith(".workers.dev")) {
  throw new Error("Safety check: booking tests may run only against the Cloudflare Preview Worker.");
}

const cookie = `storefront_customer=${encodeURIComponent(sessionToken)}`;
const api = (path, options = {}) => {
  const args = [
    "--silent", "--show-error", "--max-time", "30", "--connect-timeout", "10",
    "-w", "\\n%{http_code}",
    "-H", `Cookie: ${cookie}`,
    "-H", `Origin: ${base.origin}`,
  ];
  if (options.method === "POST") {
    args.push("-X", "POST", "-H", "Content-Type: application/json", "-H", "x-preview-test-no-notifications: 1", "--data", options.body);
  } else {
    args.push("--retry", "10", "--retry-all-errors", "--retry-delay", "2");
  }
  args.push(new URL(path, base).toString());
  const output = execFileSync("curl", args, { encoding: "utf8", maxBuffer: 1024 * 1024 });
  const separator = output.lastIndexOf("\n");
  assert.ok(separator >= 0, "Preview response did not include an HTTP status.");
  return {
    status: Number(output.slice(separator + 1).trim()),
    body: JSON.parse(output.slice(0, separator)),
  };
};
const localDatePlusDays = (days) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (key) => Number(parts.find((part) => part.type === key)?.value);
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day") + days)).toISOString().slice(0, 10);
};

const pageResponse = await api(`/api/storefront?slug=${encodeURIComponent(slug)}`);
const page = pageResponse.body;
assert.equal(pageResponse.status, 200, `Public salon page failed: ${JSON.stringify(page)}`);
assert.equal(page.bookingEnabled, true, "Online booking must be enabled.");
assert.equal(page.business?.templateKey, "beauty", "Test workspace must use the beauty template.");
assert.equal(page.customer?.authenticated, true, "Seeded test customer session must be accepted.");
const service = page.catalog?.find((item) => item.id === "qa-haircut" && item.type === "service");
assert.ok(service, "The test service must be visible on the public page.");
assert.equal(service.price, "250000", "Service price must be returned to the storefront.");

const date = localDatePlusDays(2);
const slotsResponse = await api(`/api/storefront?slug=${encodeURIComponent(slug)}&action=slots&itemId=qa-haircut&date=${date}`);
const slotsBody = slotsResponse.body;
assert.equal(slotsResponse.status, 200, `Availability lookup failed: ${JSON.stringify(slotsBody)}`);
assert.ok(Array.isArray(slotsBody.slots) && slotsBody.slots.length > 0, "At least one future slot must be available.");
const selected = slotsBody.slots[0];

const bookingBody = {
  slug,
  requestType: "appointment",
  itemId: "qa-haircut",
  preferredAt: selected.startsAt,
  note: "Automated Preview booking acceptance test; no SMS or channel notification.",
};
const firstResponse = await api("/api/storefront", {
  method: "POST",
  body: JSON.stringify(bookingBody),
});
const first = firstResponse.body;
assert.equal(firstResponse.status, 201, `First booking must be created: ${JSON.stringify(first)}`);
assert.equal(first.success, true, "Booking API must report success.");
assert.equal(first.reservation?.status, "requested", "New booking must wait for business approval.");
assert.equal(first.reservation?.service_name, service.name, "Reservation must retain the selected service.");
assert.equal(first.notificationsSuppressed, true, "Preview booking test must confirm that external notifications were suppressed.");

const duplicateResponse = await api("/api/storefront", {
  method: "POST",
  body: JSON.stringify(bookingBody),
});
const duplicate = duplicateResponse.body;
assert.equal(duplicateResponse.status, 409, `Duplicate booking must be rejected: ${JSON.stringify(duplicate)}`);

const refreshedResponse = await api(`/api/storefront?slug=${encodeURIComponent(slug)}`);
const refreshed = refreshedResponse.body;
assert.equal(refreshedResponse.status, 200, "Public customer page must reload after booking.");
assert.ok(
  refreshed.customer?.requests?.some((request) =>
    request.request_type === "appointment" && request.item_name === service.name && request.status === "new"
  ),
  "The newly created appointment must appear in the customer's request history.",
);

console.log(JSON.stringify({
  result: "passed",
  template: page.business.templateKey,
  service: service.name,
  date,
  selectedSlot: selected.startsAt,
  bookingStatus: first.reservation.status,
  duplicateBookingStatus: duplicateResponse.status,
  customerHistory: "visible",
  smsSent: false,
  externalNotifications: false,
}, null, 2));
