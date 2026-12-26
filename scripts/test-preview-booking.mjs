import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const baseUrl = process.env.PREVIEW_BASE_URL;
const slug = process.env.PREVIEW_BOOKING_SLUG;
const ownerEmail = process.env.PREVIEW_OWNER_EMAIL;
const ownerPassword = process.env.PREVIEW_OWNER_PASSWORD;

if (!baseUrl || !slug || !ownerEmail || !ownerPassword) {
  throw new Error("Set PREVIEW_BASE_URL, PREVIEW_BOOKING_SLUG and Preview owner credentials.");
}

const base = new URL(baseUrl);
if (base.protocol !== "https:" || !base.hostname.includes("cloudflare-preview") || !base.hostname.endsWith(".workers.dev")) {
  throw new Error("Safety check: booking tests may run only against the Cloudflare Preview Worker.");
}

const phone = "98999" + String(Date.now()).slice(-7);
const customerName = "Preview Booking QA";
const otpHeaders = { "content-type": "application/json", origin: base.origin, "x-preview-test-no-notifications": "1" };
const otpRequest = await fetch(new URL("/api/storefront", base), {
  method: "POST",
  headers: otpHeaders,
  body: JSON.stringify({ action: "send_otp", slug, customerName, customerPhone: phone }),
  signal: AbortSignal.timeout(60_000),
});
const otpBody = await otpRequest.json().catch(() => ({}));
assert.equal(otpRequest.status, 200, "Could not create the synthetic Preview customer session: " + JSON.stringify(otpBody));
assert.equal(otpBody.previewOnly, true, "Booking acceptance must use the Preview-only OTP bypass.");
assert.match(String(otpBody.previewCode || ""), /^\d{6}$/, "Preview OTP must return a six-digit test code.");
const verifyRequest = await fetch(new URL("/api/storefront", base), {
  method: "POST",
  headers: otpHeaders,
  body: JSON.stringify({ action: "verify_otp", slug, customerName, customerPhone: phone, code: otpBody.previewCode }),
  signal: AbortSignal.timeout(60_000),
});
const verifyBody = await verifyRequest.json().catch(() => ({}));
assert.equal(verifyRequest.status, 200, "Could not verify the synthetic Preview customer: " + JSON.stringify(verifyBody));
const setCookies = typeof verifyRequest.headers.getSetCookie === "function"
  ? verifyRequest.headers.getSetCookie()
  : [verifyRequest.headers.get("set-cookie")].filter(Boolean);
const cookie = setCookies.flatMap(item => item.split(/,(?=\s*[^;,\s]+=)/g))
  .map(item => item.split(";")[0].trim()).filter(Boolean).join("; ");
assert.match(cookie, /^storefront_customer=.+$/, "Verified Preview customer cookie was not created.");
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
async function ownerSignIn() {
  const response = await fetch(new URL("/api/auth/sign-in/email", base), {
    method: "POST",
    headers: { "content-type": "application/json", origin: base.origin },
    body: JSON.stringify({ email: ownerEmail, password: ownerPassword, rememberMe: true }),
    signal: AbortSignal.timeout(60_000),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, "Preview owner sign-in failed: " + JSON.stringify(body));
  const cookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const value = cookies.flatMap(item => item.split(/,(?=\s*[^;,\s]+=)/g))
    .map(item => item.split(";")[0].trim()).filter(Boolean).join("; ");
  assert.ok(value, "Preview owner session cookie was not returned.");
  return value + "; hirapp_workspace=5de910c0-237c-4330-a4c6-aade3f07d580";
}
const ownerCookie = await ownerSignIn();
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
    signal: AbortSignal.timeout(60_000),
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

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

// Exercise the complete deposit path using the isolated, OTP-verified Preview customer session.
const workspaceList = await ownerApi("/api/workspaces");
assert.equal(workspaceList.status, 200, "Owner workspace selector API failed: " + JSON.stringify(workspaceList.body));
assert.ok(workspaceList.body.workspaces?.some(workspace => workspace.id === "5de910c0-237c-4330-a4c6-aade3f07d580"), "Owner workspace list must include the isolated salon Preview workspace. Accessible workspaces: " + JSON.stringify(workspaceList.body.workspaces?.map(workspace => ({id:workspace.id,name:workspace.name,slug:workspace.slug,template_key:workspace.template_key,has_bot:workspace.has_bot,is_owner:workspace.is_owner}))));
const businessDataResponse = await ownerApi("/api/business-data");
assert.equal(businessDataResponse.status, 200, "Owner business data read failed before deposit test.");
assert.equal(businessDataResponse.body.canManage, true, "Deposit acceptance test must use the Preview Workspace owner.");
const originalBusinessData = businessDataResponse.body.businessData;
const activeServices = (originalBusinessData?.catalogItems || []).filter(item => item.type === "service" && item.available !== false);
assert.ok(activeServices.length >= 2, "Public salon catalog must expose multiple active services.");
const depositTestData = structuredClone(originalBusinessData);
const depositService = depositTestData.catalogItems?.find(item => item.id === "qa-haircut" && item.type === "service");
assert.ok(depositService, "Deposit test service must exist in the isolated Preview Workspace.");

// Exercise a single reservation containing two sequential services.
const multiTestData = structuredClone(originalBusinessData);
const multiBaseService = multiTestData.catalogItems?.find(item => item.id === "qa-haircut" && item.type === "service");
assert.ok(multiBaseService, "Multi-service test requires the isolated Preview haircut service.");
multiTestData.catalogItems = (multiTestData.catalogItems || []).filter(item => item.id !== "qa-hair-color");
multiTestData.catalogItems.push({
  ...multiBaseService,
  id: "qa-hair-color",
  name: "QA hair color",
  duration: "30",
  price: "100000",
  priceUnit: "تومان",
  priceFrom: false,
});
let multiReservationId = "";
try {
  const configuredMulti = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: multiTestData } });
  assert.equal(configuredMulti.status, 200, "Could not configure the temporary second Preview service: " + JSON.stringify(configuredMulti.body));
  const multiDate = localDatePlusDays(4);
  const multiSlots = await api(`/api/storefront?slug=${encodeURIComponent(slug)}&action=slots&itemIds=qa-haircut%2Cqa-hair-color&date=${multiDate}`);
  assert.equal(multiSlots.status, 200, "Multi-service availability lookup failed: " + JSON.stringify(multiSlots.body));
  assert.ok(multiSlots.body.slots?.length, "Multi-service booking requires a slot long enough for both services.");
  const multiBooking = await api("/api/storefront", {
    method: "POST",
    body: JSON.stringify({
      slug,
      requestType: "appointment",
      itemIds: ["qa-haircut", "qa-hair-color"],
      preferredAt: multiSlots.body.slots[0].startsAt,
      note: "QA multi-service acceptance test; notifications suppressed.",
    }),
  });
  assert.equal(multiBooking.status, 201, "Two services must be accepted in one reservation: " + JSON.stringify(multiBooking.body));
  multiReservationId = multiBooking.body.reservation?.id || "";
  assert.ok(multiReservationId, "Multi-service reservation must include its id.");
  assert.match(multiBooking.body.reservation.service_name, /QA hair color/);
  assert.ok(String(multiBooking.body.reservation.service_name).includes(multiBaseService.name), "Reservation must retain both selected service names.");
  assert.equal(multiBooking.body.reservation.items?.length, 2, "Reservation response must expose two service snapshots.");
  assert.deepEqual(multiBooking.body.reservation.items.map(item => item.service_id), ["qa-haircut", "qa-hair-color"]);

  assert.equal(multiBooking.body.notificationsSuppressed, true, "Multi-service test must suppress external notifications.");
  console.log("Preview multi-service acceptance passed: two services, combined availability, one reservation and no external notifications.");
} finally {
  if (multiReservationId) {
    const completed = await ownerApi("/api/business-reservations", { method: "PUT", body: { id: multiReservationId, status: "completed" } });
    assert.equal(completed.status, 200, "Could not close the synthetic multi-service reservation.");
  }
  const restoredMulti = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: originalBusinessData } });
  assert.equal(restoredMulti.status, 200, "Could not restore business data after multi-service acceptance test.");
}
depositService.price = "250000";
depositService.priceUnit = "تومان";
depositTestData.booking = {
  ...(depositTestData.booking || {}),
  enabled: true,
  confirmationMode: "deposit",
  deposit: {
    ...(depositTestData.booking?.deposit || {}),
    required: true,
    method: "fixed",
    amount: "50000",
    unit: "تومان",
    paymentInstructions: "پرداخت آزمایشی Preview",
    accountName: "حساب آزمایشی",
    cardNumber: "0000000000000000",
  },
};
let depositReservationId = "";
try {
  const configured = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: depositTestData } });
  assert.equal(configured.status, 200, "Could not enable the temporary Preview deposit policy: " + JSON.stringify(configured.body));

  const depositDate = localDatePlusDays(3);
  const depositSlotsResponse = await api(`/api/storefront?slug=${encodeURIComponent(slug)}&action=slots&itemId=qa-haircut&date=${depositDate}`);
  assert.equal(depositSlotsResponse.status, 200, "Deposit booking availability lookup failed.");
  assert.ok(depositSlotsResponse.body.slots?.length, "Deposit test requires an available future slot.");
  const depositBooking = await api("/api/storefront", {
    method: "POST",
    body: JSON.stringify({
      slug,
      requestType: "appointment",
      itemId: "qa-haircut",
      preferredAt: depositSlotsResponse.body.slots[0].startsAt,
      note: "QA deposit acceptance test; notifications suppressed.",
    }),
  });
  assert.equal(depositBooking.status, 201, "Deposit booking must be created: " + JSON.stringify(depositBooking.body));
  depositReservationId = depositBooking.body.reservation?.id || "";
  assert.ok(depositReservationId, "Deposit booking response must include its reservation id.");
  assert.equal(depositBooking.body.reservation.status, "requested", "Deposit booking must await receipt review.");
  assert.equal(depositBooking.body.reservation.confirmation_mode, "deposit", "Deposit confirmation policy must be stored.");
  assert.equal(Number(depositBooking.body.reservation.deposit_amount_minor), 500000, "Fixed deposit in toman must be stored in rial minor units.");
  assert.equal(depositBooking.body.reservation.deposit_status, "pending", "Deposit must start in pending state.");

  const submitted = await api(`/api/storefront?slug=${encodeURIComponent(slug)}&action=submit_deposit`, {
    method: "POST",
    body: JSON.stringify({ slug, action: "submit_deposit", reservationId: depositReservationId, reference: "QA-DEPOSIT-" + Date.now() }),
  });
  assert.equal(submitted.status, 200, "Customer must be able to submit a deposit reference: " + JSON.stringify(submitted.body));

  const reviewed = await ownerApi("/api/business-reservations", {
    method: "PUT",
    body: { action: "review_deposit", id: depositReservationId, decision: "approved", note: "QA approval; no customer notification." },
  });
  assert.equal(reviewed.status, 200, "Owner must be able to approve the submitted deposit: " + JSON.stringify(reviewed.body));
  assert.equal(reviewed.body.reservation?.deposit_status, "approved", "Approved receipt must update deposit status.");
  assert.equal(reviewed.body.reservation?.status, "confirmed", "Approved deposit-mode booking must become confirmed.");
  assert.ok(reviewed.body.reservation?.deposit_reviewed_at, "Deposit review timestamp must be recorded.");
  console.log("Preview deposit acceptance passed: fixed toman amount, customer reference submission, owner review and automatic booking confirmation; external notifications suppressed.");
} finally {
  if (depositReservationId) {
    const completed = await ownerApi("/api/business-reservations", {
      method: "PUT",
      body: { id: depositReservationId, status: "completed" },
    });
    assert.equal(completed.status, 200, "Could not close the synthetic Preview deposit reservation.");
  }
  const restored = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: originalBusinessData } });
  assert.equal(restored.status, 200, "Could not restore the original Preview business data after deposit test.");
}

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
