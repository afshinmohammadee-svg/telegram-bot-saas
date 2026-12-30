import assert from "node:assert/strict";

const baseUrl = process.env.PREVIEW_BASE_URL;
const ownerEmail = process.env.PREVIEW_OWNER_EMAIL;
const ownerPassword = process.env.PREVIEW_OWNER_PASSWORD;
if (!baseUrl || !ownerEmail || !ownerPassword) {
  throw new Error("Set PREVIEW_BASE_URL and Preview owner credentials.");
}
const base = new URL(baseUrl);
if (base.protocol !== "https:" || !base.hostname.includes("cloudflare-preview") || !base.hostname.endsWith(".workers.dev")) {
  throw new Error("Safety check: booking tests may run only against the Cloudflare Preview Worker.");
}

async function ownerSignIn() {
  const response = await fetch(new URL("/api/auth/sign-in/email", base), {
    method: "POST",
    headers: { "content-type": "application/json", origin: base.origin },
    body: JSON.stringify({ email: ownerEmail, password: ownerPassword, rememberMe: true }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, "Preview owner sign-in failed: " + JSON.stringify(body));
  const cookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const value = cookies.flatMap(item => item.split(/,(?=\\s*[^;,\\s]+=)/g))
    .map(item => item.split(";")[0].trim()).filter(Boolean).join("; ");
  assert.ok(value, "Preview owner session cookie was not returned.");
  return value;
}
console.log('[booking-qa] owner sign-in started');
let ownerCookie = await ownerSignIn();
console.log('[booking-qa] owner sign-in passed');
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
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

console.log('[booking-qa] resolving owner workspace');
const workspaceList = await ownerApi("/api/workspaces");
assert.equal(workspaceList.status, 200, "Owner workspace selector API failed: " + JSON.stringify(workspaceList.body));
const ownerWorkspace = (workspaceList.body.workspaces || []).find(workspace => workspace.has_bot && workspace.is_owner && workspace.template_key === "beauty")
  || (workspaceList.body.workspaces || []).find(workspace => workspace.has_bot && workspace.is_owner)
  || (workspaceList.body.workspaces || []).find(workspace => workspace.has_bot);
assert.ok(ownerWorkspace?.id && ownerWorkspace?.slug, "Preview owner must have an accessible workspace with a bot: " + JSON.stringify(workspaceList.body.workspaces));
ownerCookie += "; hirapp_workspace=" + ownerWorkspace.id;

console.log('[booking-qa] reading baseline business data');
const businessDataResponse = await ownerApi("/api/business-data");
assert.equal(businessDataResponse.status, 200, "Owner business data read failed before booking test: " + JSON.stringify(businessDataResponse.body));
assert.equal(businessDataResponse.body.canManage, true, "Booking acceptance requires an owner-managed Preview workspace.");
const originalBusinessData = structuredClone(businessDataResponse.body.businessData || {});
assert.ok(originalBusinessData && typeof originalBusinessData === "object", "Preview owner business data is missing.");
// Remove stale synthetic catalog entries left by interrupted Preview runs from the restore baseline.
originalBusinessData.catalogItems = (Array.isArray(originalBusinessData.catalogItems) ? originalBusinessData.catalogItems : [])
  .filter(item => !["qa-haircut", "qa-hair-color"].includes(String(item?.id || "")));
// Cancel only the unmistakable synthetic customer rows from earlier runs before choosing a slot.
const priorReservations = await ownerApi("/api/business-reservations");
assert.equal(priorReservations.status, 200, "Could not inspect Preview reservations before QA cleanup: " + JSON.stringify(priorReservations.body));
for (const reservation of priorReservations.body.reservations || []) {
  const synthetic = reservation.channel === "web"
    && reservation.customer_name === "Preview Booking QA"
    && String(reservation.customer_phone || "").startsWith("0999")
    && String(reservation.service_name || "").startsWith("خدمت آزمایشی رزرو");
  if (!synthetic) continue;
  const cancelled = await ownerApi("/api/business-reservations", {
    method: "PUT", body: { id: reservation.id, status: "cancelled" },
  });
  assert.equal(cancelled.status, 200, "Could not cancel a stale synthetic Preview reservation: " + JSON.stringify(cancelled.body));
}

const timezoneCandidate = String(originalBusinessData.businessInfo?.timezone || "Asia/Tehran");
let timezone = timezoneCandidate;
try { new Intl.DateTimeFormat("en", { timeZone: timezone }).format(new Date()); } catch { timezone = "Asia/Tehran"; }
const testHours = ["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"].map(day => ({
  day, open: "09:00", close: "18:00", enabled: true,
}));
const makeService = (id, name, duration, price) => ({
  id, name, type: "service", description: "Temporary automated Preview acceptance fixture",
  price: String(price), priceUnit: "تومان", available: true, duration: String(duration), capacity: "1",
  category: "QA", categoryId: "", subcategory: "", image: "", colors: [], resourceIds: [],
});
const testBusinessData = {
  ...originalBusinessData,
  hours: testHours,
  businessInfo: { ...(originalBusinessData.businessInfo || {}), timezone },
  booking: {
    ...(originalBusinessData.booking || {}),
    enabled: true,
    advanceDays: "14",
    slotMinutes: "30",
    confirmationMode: "immediate",
    resources: [],
    deposit: { ...(originalBusinessData.booking?.deposit || {}), required: false },
  },
  catalogItems: [
    ...(Array.isArray(originalBusinessData.catalogItems) ? originalBusinessData.catalogItems : []).filter(item => !["qa-haircut","qa-hair-color"].includes(item.id)),
    makeService("qa-haircut", "خدمت آزمایشی رزرو", 30, 250000),
  ],
};
console.log('[booking-qa] applying temporary booking fixtures');
const configured = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: testBusinessData } });
assert.equal(configured.status, 200, "Could not configure temporary Preview booking fixtures: " + JSON.stringify(configured.body));

let primaryReservationId = "";
let multiReservationId = "";
let depositReservationId = "";
let percentageReservationId = "";
let testFailure = null;
try {
  const slug = ownerWorkspace.slug;
  const phone = "9890000000" + String(Date.now()).slice(-2);
  const customerName = "Preview Booking QA";
  const otpHeaders = { "content-type": "application/json", origin: base.origin, "x-preview-test-no-notifications": "1", "x-preview-test-otp-bypass": "1" };
  console.log('[booking-qa] requesting synthetic customer OTP');
  const otpRequest = await fetch(new URL("/api/storefront", base), {
    method: "POST",
    headers: otpHeaders,
    body: JSON.stringify({ action: "send_otp", slug, customerName, customerPhone: phone }),
    signal: AbortSignal.timeout(20_000),
  });
  const otpBody = await otpRequest.json().catch(() => ({}));
  assert.equal(otpRequest.status, 200, "Could not create the synthetic Preview customer session: " + JSON.stringify(otpBody));
  assert.equal(otpBody.previewOnly, true, "Booking acceptance must use the Preview-only OTP bypass.");
  assert.match(String(otpBody.previewCode || ""), /^\d{6}$/, "Preview OTP must return a six-digit test code.");
  const verifyRequest = await fetch(new URL("/api/storefront", base), {
    method: "POST",
    headers: otpHeaders,
    body: JSON.stringify({ action: "verify_otp", slug, customerName, customerPhone: phone, code: otpBody.previewCode }),
    signal: AbortSignal.timeout(20_000),
  });
  const verifyBody = await verifyRequest.json().catch(() => ({}));
  assert.equal(verifyRequest.status, 200, "Could not verify the synthetic Preview customer: " + JSON.stringify(verifyBody));
  const setCookies = typeof verifyRequest.headers.getSetCookie === "function"
    ? verifyRequest.headers.getSetCookie()
    : [verifyRequest.headers.get("set-cookie")].filter(Boolean);
  const customerCookie = setCookies.flatMap(item => item.split(/,(?=\\s*[^;,\\s]+=)/g))
    .map(item => item.split(";")[0].trim()).filter(Boolean).join("; ");
  assert.match(customerCookie, /^storefront_customer=.+$/, "Verified Preview customer cookie was not created.");

  const api = async (path, options = {}) => {
    const response = await fetch(new URL(path, base), {
      method: options.method || "GET",
      headers: {
        cookie: customerCookie,
        origin: base.origin,
        ...(options.method === "POST" ? {
          "content-type": "application/json",
          "x-preview-test-no-notifications": "1",
        } : {}),
      },
      ...(options.method === "POST" ? { body: options.body } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const body = await response.json().catch(() => ({}));
    return { status: response.status, body };
  };
  const localDatePlusDays = days => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const get = key => Number(parts.find(part => part.type === key)?.value);
    return new Date(Date.UTC(get("year"), get("month") - 1, get("day") + days)).toISOString().slice(0, 10);
  };

  console.log('[booking-qa] loading storefront');
  const pageResponse = await api(`/api/storefront?slug=${encodeURIComponent(slug)}`);
  const page = pageResponse.body;
  assert.equal(pageResponse.status, 200, `Public owner storefront failed: ${JSON.stringify(page)}`);
  assert.equal(page.bookingEnabled, true, "Online booking must be enabled for the selected owner workspace.");
  assert.ok(page.business?.templateKey, "Storefront must retain the selected business-industry template.");
  assert.equal(page.customer?.authenticated, true, "Verified Preview customer session must be accepted.");
  const service = page.catalog?.find(item => item.id === "qa-haircut" && item.type === "service");
  assert.ok(service, "The temporary booking service must be visible on the public page.");
  assert.equal(service.price, "250000", "Service price must be returned to the storefront.");

  const date = localDatePlusDays(2);
  console.log('[booking-qa] looking up first available slot');
  const slotsResponse = await api(`/api/storefront?slug=${encodeURIComponent(slug)}&action=slots&itemId=qa-haircut&date=${date}`);
  assert.equal(slotsResponse.status, 200, "Availability lookup failed: " + JSON.stringify(slotsResponse.body));
  assert.ok(Array.isArray(slotsResponse.body.slots) && slotsResponse.body.slots.length > 0, "At least one future slot must be available.");
  const selected = slotsResponse.body.slots[0];
  const bookingBody = {
    slug, requestType: "appointment", itemId: "qa-haircut", preferredAt: selected.startsAt,
    note: "Automated Preview booking acceptance test; no SMS or channel notification.",
  };
  console.log('[booking-qa] creating first booking');
  const firstResponse = await api("/api/storefront", { method: "POST", body: JSON.stringify(bookingBody) });
  const first = firstResponse.body;
  assert.equal(firstResponse.status, 201, "First booking must be created: " + JSON.stringify(first));
  assert.equal(first.success, true, "Booking API must report success.");
  assert.equal(first.reservation?.status, "requested", "New booking must wait for business approval.");
  assert.equal(first.reservation?.service_name, service.name, "Reservation must retain the selected service.");
  assert.equal(first.notificationsSuppressed, true, "Preview booking test must confirm external notifications were suppressed.");
  primaryReservationId = first.reservation?.id || "";
  assert.ok(primaryReservationId, "First booking must include its reservation id.");

  console.log('[booking-qa] checking duplicate-slot rejection');
  const duplicateResponse = await api("/api/storefront", { method: "POST", body: JSON.stringify(bookingBody) });
  assert.equal(duplicateResponse.status, 409, "Duplicate booking must be rejected: " + JSON.stringify(duplicateResponse.body));

  const multiTestData = structuredClone(testBusinessData);
  const multiBaseService = multiTestData.catalogItems.find(item => item.id === "qa-haircut" && item.type === "service");
  assert.ok(multiBaseService, "Multi-service test requires the temporary Preview service.");
  multiTestData.catalogItems = multiTestData.catalogItems.filter(item => item.id !== "qa-hair-color");
  multiTestData.catalogItems.push({
    ...multiBaseService, id: "qa-hair-color", name: "QA second service",
    duration: "30", price: "100000", priceUnit: "تومان", priceFrom: false,
  });
  const configuredMulti = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: multiTestData } });
  assert.equal(configuredMulti.status, 200, "Could not configure the temporary second Preview service: " + JSON.stringify(configuredMulti.body));
  console.log('[booking-qa] checking multi-service booking');
  const multiDate = localDatePlusDays(4);
  const multiSlots = await api(`/api/storefront?slug=${encodeURIComponent(slug)}&action=slots&itemIds=qa-haircut%2Cqa-hair-color&date=${multiDate}`);
  assert.equal(multiSlots.status, 200, "Multi-service availability lookup failed: " + JSON.stringify(multiSlots.body));
  assert.ok(multiSlots.body.slots?.length, "Multi-service booking requires a slot long enough for both services.");
  const multiBooking = await api("/api/storefront", {
    method: "POST",
    body: JSON.stringify({
      slug, requestType: "appointment", itemIds: ["qa-haircut","qa-hair-color"],
      preferredAt: multiSlots.body.slots[0].startsAt,
      note: "QA multi-service acceptance test; notifications suppressed.",
    }),
  });
  assert.equal(multiBooking.status, 201, "Two services must be accepted in one reservation: " + JSON.stringify(multiBooking.body));
  multiReservationId = multiBooking.body.reservation?.id || "";
  assert.ok(multiReservationId, "Multi-service reservation must include its id.");
  assert.match(multiBooking.body.reservation.service_name, /QA second service/);
  assert.ok(String(multiBooking.body.reservation.service_name).includes(service.name), "Reservation must retain both selected service names.");
  assert.equal(multiBooking.body.reservation.items?.length, 2, "Reservation response must expose two service snapshots.");
  assert.deepEqual(multiBooking.body.reservation.items.map(item => item.service_id), ["qa-haircut","qa-hair-color"]);
  assert.equal(multiBooking.body.notificationsSuppressed, true, "Multi-service test must suppress external notifications.");

  console.log('[booking-qa] checking fixed-deposit booking and review');
  const depositTestData = structuredClone(testBusinessData);
  const depositService = depositTestData.catalogItems.find(item => item.id === "qa-haircut" && item.type === "service");
  assert.ok(depositService, "Deposit test service must exist in the temporary Preview workspace.");
  depositService.price = "250000";
  depositService.priceUnit = "تومان";
  depositTestData.booking = {
    ...(depositTestData.booking || {}),
    enabled: true,
    confirmationMode: "deposit",
    deposit: {
      ...(depositTestData.booking?.deposit || {}),
      required: true, method: "fixed", amount: "50000", unit: "تومان",
      paymentInstructions: "پرداخت آزمایشی Preview", accountName: "حساب آزمایشی",
      cardNumber: "0000000000000000",
    },
  };
  const configuredDeposit = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: depositTestData } });
  assert.equal(configuredDeposit.status, 200, "Could not enable the temporary Preview deposit policy: " + JSON.stringify(configuredDeposit.body));
  const persistedDepositPolicy = await ownerApi("/api/business-data");
  assert.equal(persistedDepositPolicy.status, 200, "Could not reload the Preview deposit policy: " + JSON.stringify(persistedDepositPolicy.body));
  assert.equal(persistedDepositPolicy.body.businessData?.booking?.confirmationMode, "deposit", "Business data normalization must preserve deposit confirmation mode.");
  assert.equal(persistedDepositPolicy.body.businessData?.booking?.deposit?.required, true, "Business data normalization must preserve required deposit settings.");
  assert.equal(persistedDepositPolicy.body.businessData?.booking?.deposit?.amount, "50000", "Business data normalization must preserve the configured deposit amount.");
  const depositDate = localDatePlusDays(3);
  const depositSlots = await api(`/api/storefront?slug=${encodeURIComponent(slug)}&action=slots&itemId=qa-haircut&date=${depositDate}`);
  assert.equal(depositSlots.status, 200, "Deposit booking availability lookup failed: " + JSON.stringify(depositSlots.body));
  assert.ok(depositSlots.body.slots?.length, "Deposit test requires an available future slot.");
  const depositBooking = await api("/api/storefront", {
    method: "POST",
    body: JSON.stringify({
      slug, requestType: "appointment", itemId: "qa-haircut",
      preferredAt: depositSlots.body.slots[0].startsAt,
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

  console.log('[booking-qa] checking percentage deposit');
  // Percentage-deposit acceptance: 20% of the 250,000 toman service is 500,000 rial.
  const percentageData = structuredClone(depositTestData);
  percentageData.booking.deposit = { ...percentageData.booking.deposit, method: "percentage", amount: "20", unit: "تومان" };
  const configuredPercentage = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: percentageData } });
  assert.equal(configuredPercentage.status, 200, "Could not configure percentage deposit: " + JSON.stringify(configuredPercentage.body));
  const percentageDate = localDatePlusDays(5);
  const percentageSlots = await api(`/api/storefront?slug=${encodeURIComponent(slug)}&action=slots&itemId=qa-haircut&date=${percentageDate}`);
  assert.equal(percentageSlots.status, 200, "Percentage-deposit availability lookup failed: " + JSON.stringify(percentageSlots.body));
  assert.ok(percentageSlots.body.slots?.length, "Percentage-deposit test requires an available slot.");
  const percentageBooking = await api("/api/storefront", { method: "POST", body: JSON.stringify({
    slug, requestType: "appointment", itemId: "qa-haircut", preferredAt: percentageSlots.body.slots[0].startsAt,
    note: "QA percentage deposit; notifications suppressed.",
  }) });
  assert.equal(percentageBooking.status, 201, "Percentage-deposit booking must be created: " + JSON.stringify(percentageBooking.body));
  percentageReservationId = percentageBooking.body.reservation?.id || "";
  assert.ok(percentageReservationId, "Percentage-deposit reservation id is missing.");
  assert.equal(Number(percentageBooking.body.reservation.deposit_amount_minor), 500000, "20% deposit must be calculated correctly in rial minor units.");
  assert.equal(percentageBooking.body.reservation.deposit_status, "pending", "Percentage deposit must start pending.");

  console.log('[booking-qa] checking phone block and unblock');
  // Phone block must reject OTP and booking; unblock must restore the customer path.
  const blockedPhone = phone;
  const blockResponse = await ownerApi("/api/business-reservations", { method: "POST", body: {
    action: "block_phone", phone: blockedPhone, reason: "Automated Preview QA block", days: 1,
  } });
  assert.equal(blockResponse.status, 200, "Owner could not block the synthetic customer phone: " + JSON.stringify(blockResponse.body));
  const blockedOtp = await fetch(new URL("/api/storefront", base), {
    method: "POST", headers: otpHeaders,
    body: JSON.stringify({ action: "send_otp", slug, customerName, customerPhone: blockedPhone }),
    signal: AbortSignal.timeout(20_000),
  });
  const blockedOtpBody = await blockedOtp.json().catch(() => ({}));
  assert.equal(blockedOtp.status, 403, "Blocked customer must not receive OTP: " + JSON.stringify(blockedOtpBody));
  const unblockResponse = await ownerApi("/api/business-reservations", { method: "POST", body: {
    action: "unblock_phone", phone: blockedPhone,
  } });
  assert.equal(unblockResponse.status, 200, "Owner could not unblock the synthetic customer phone: " + JSON.stringify(unblockResponse.body));
  assert.equal(unblockResponse.body.unblocked, true, "Unblock action must deactivate the active block.");
  const restoredOtp = await fetch(new URL("/api/storefront", base), {
    method: "POST", headers: otpHeaders,
    body: JSON.stringify({ action: "send_otp", slug, customerName, customerPhone: blockedPhone }),
    signal: AbortSignal.timeout(20_000),
  });
  const restoredOtpBody = await restoredOtp.json().catch(() => ({}));
  assert.equal(restoredOtp.status, 200, "Unblocked customer must regain OTP access: " + JSON.stringify(restoredOtpBody));
  assert.equal(restoredOtpBody.previewOnly, true, "Unblocked OTP must remain Preview-only.");

  console.log('[booking-qa] checking customer request history');
  const refreshedResponse = await api(`/api/storefront?slug=${encodeURIComponent(slug)}`);
  const refreshed = refreshedResponse.body;
  assert.equal(refreshedResponse.status, 200, "Public customer page must reload after booking.");
  assert.ok(
    refreshed.customer?.requests?.some(request =>
      request.request_type === "appointment" && request.item_name === service.name && request.status === "new"
    ),
    "The newly created appointment must appear in the customer's request history.",
  );
  console.log(JSON.stringify({
    result: "passed", workspace: ownerWorkspace.name, template: page.business.templateKey,
    service: service.name, date, selectedSlot: selected.startsAt,
    bookingStatus: first.reservation.status, duplicateBookingStatus: duplicateResponse.status,
    multiService: "passed", fixedDepositReview: "passed", percentageDeposit: "passed", phoneBlockUnblock: "passed", customerHistory: "visible",
    smsSent: false, externalNotifications: false,
  }, null, 2));
} catch (error) {
  testFailure = error;
} finally {
  console.log('[booking-qa] restoring Preview fixtures and cancelling QA reservations');
  const cleanupErrors = [];
  for (const id of [percentageReservationId, multiReservationId, depositReservationId, primaryReservationId]) {
    if (!id) continue;
    try {
      const cancelled = await ownerApi("/api/business-reservations", { method: "PUT", body: { id, status: "cancelled" } });
      if (cancelled.status !== 200) cleanupErrors.push("Could not cancel synthetic Preview reservation " + id + ": " + JSON.stringify(cancelled.body));
    } catch (error) {
      cleanupErrors.push("Could not cancel synthetic Preview reservation " + id + ": " + String(error));
    }
  }
  try {
    const restored = await ownerApi("/api/business-data", { method: "PUT", body: { businessData: originalBusinessData } });
    if (restored.status !== 200) cleanupErrors.push("Could not restore Preview owner business data: " + JSON.stringify(restored.body));
  } catch (error) {
    cleanupErrors.push("Could not restore Preview owner business data: " + String(error));
  }
  if (testFailure && cleanupErrors.length) throw new AggregateError([testFailure, ...cleanupErrors.map(message => new Error(message))], "Preview booking acceptance and cleanup failed.");
  if (cleanupErrors.length) throw new Error(cleanupErrors.join("\\n"));
}
if (testFailure) throw testFailure;
