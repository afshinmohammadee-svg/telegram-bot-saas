import assert from "node:assert/strict";

const baseUrl = process.env.PREVIEW_BASE_URL;
const email = process.env.PREVIEW_OWNER_EMAIL;
const password = process.env.PREVIEW_OWNER_PASSWORD;
if (!baseUrl || !email || !password) {
  throw new Error("Set PREVIEW_BASE_URL, PREVIEW_OWNER_EMAIL and PREVIEW_OWNER_PASSWORD.");
}
const base = new URL(baseUrl);
if (base.protocol !== "https:" || !base.hostname.includes("cloudflare-preview") || !base.hostname.endsWith(".workers.dev")) {
  throw new Error("Safety check: reservation acceptance tests may run only against the Cloudflare Preview Worker.");
}

const login = await fetch(new URL("/api/auth/sign-in/email", base), {
  method: "POST",
  headers: { "content-type": "application/json", origin: base.origin },
  body: JSON.stringify({ email, password, rememberMe: true }),
  signal: AbortSignal.timeout(60_000),
});
const loginBody = await login.json().catch(() => ({}));
assert.equal(login.status, 200, "Preview owner sign-in failed: " + JSON.stringify(loginBody));
const setCookies = typeof login.headers.getSetCookie === "function"
  ? login.headers.getSetCookie()
  : [login.headers.get("set-cookie")].filter(Boolean);
const cookie = setCookies.flatMap(value => value.split(/,(?=\s*[^;,\s]+=)/g))
  .map(value => value.split(";")[0].trim()).filter(Boolean).join("; ");
assert.ok(cookie, "Preview owner session cookie was not returned.");
let ownerCookie = cookie;

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(new URL(path, base), {
      method: options.method || "GET",
      headers: { cookie: ownerCookie, origin: base.origin, "x-preview-test-no-notifications": "1", ...(options.body ? { "content-type": "application/json" } : {}) },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    throw new Error("Preview API request failed or timed out (" + path + "): " + String(error?.message || error));
  }
  const responseText = await response.text();
  let body = {};
  if (responseText) {
    try { body = JSON.parse(responseText); }
    catch { body = { raw: responseText.slice(0, 2000) }; }
  }
  return { status: response.status, body, contentType: response.headers.get("content-type") || "" };
}

const workspaceList = await api("/api/workspaces");
assert.equal(workspaceList.status, 200, "Owner workspace selector API failed: " + JSON.stringify(workspaceList.body));
const ownerWorkspace = (workspaceList.body.workspaces || []).find(workspace => workspace.has_bot && workspace.is_owner && workspace.template_key === "beauty")
  || (workspaceList.body.workspaces || []).find(workspace => workspace.has_bot && workspace.is_owner)
  || (workspaceList.body.workspaces || []).find(workspace => workspace.has_bot);
assert.ok(ownerWorkspace?.id, "Preview owner must have a workspace with a bot.");
ownerCookie += "; hirapp_workspace=" + ownerWorkspace.id;

async function apiWithTransientRetry(path, options = {}, attempts = 4) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const result = await api(path, options);
      const transient = result.status >= 500 || result.body?.code === "AUTH_TIMEOUT";
      if (!transient || attempt === attempts - 1) return result;
      lastError = new Error("Transient Preview API response: " + JSON.stringify(result.body));
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 750 * (attempt + 1)));
  }
  throw lastError || new Error("Preview API retry attempts exhausted.");
}
const localDate = (date, timezone) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = key => parts.find(part => part.type === key)?.value || "";
  return get("year") + "-" + get("month") + "-" + get("day");
};
const addDays = (iso, count) => {
  const date = new Date(iso + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
};
const dayName = iso => ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"][new Date(iso + "T12:00:00Z").getUTCDay()];
const localDateTimeToUtc = (iso, clock, timezone) => {
  const [year, month, day] = iso.split("-").map(Number);
  const [hour, minute] = clock.split(":").map(Number);
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = wanted;
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(candidate));
    const get = key => Number(parts.find(part => part.type === key)?.value || 0);
    candidate += wanted - Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  }
  return new Date(candidate);
};
const timeMinutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const clockText = value => String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(value % 60).padStart(2, "0");

const initialDataResponse = await api("/api/business-data");
assert.equal(initialDataResponse.status, 200, "Business data read failed: " + JSON.stringify(initialDataResponse.body));
assert.equal(initialDataResponse.body.canManage, true, "The configured Preview account must own its workspace.");
const rawOriginalData = initialDataResponse.body.businessData;
assert.ok(rawOriginalData && Array.isArray(rawOriginalData.catalogItems), "Business data is incomplete.");
const testHours = ["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"].map(day => ({ day, open: "09:00", close: "18:00", enabled: true }));
const isQaFixture = value => String(value?.id || "").startsWith("qa-manual-");
const originalData = {
  ...rawOriginalData,
  catalogItems: rawOriginalData.catalogItems.filter(item => !isQaFixture(item)),
  catalogCategories: (rawOriginalData.catalogCategories || []).filter(item => !isQaFixture(item)),
  menuItems: (rawOriginalData.menuItems || []).filter(item => !isQaFixture(item)),
  booking: {
    ...(rawOriginalData.booking || {}),
    resources: (rawOriginalData.booking?.resources || []).filter(item => !isQaFixture(item)),
  },
};
// Previous interrupted Preview runs may leave only clearly tagged QA fixtures behind.
// Strip those fixtures before the next test so each run starts from a clean snapshot.
if (JSON.stringify(originalData) !== JSON.stringify(rawOriginalData)) {
  const cleanup = await api("/api/business-data", { method: "PUT", body: { businessData: originalData } });
  assert.equal(cleanup.status, 200, "Could not remove stale QA-only Preview fixtures: " + JSON.stringify(cleanup.body));
}
const timezone = originalData.businessInfo?.timezone || "Asia/Tehran";

// Complete only stale reservations created by this automated test's reserved dummy phone range.
const staleReservationsResponse = await api("/api/business-reservations");
assert.equal(staleReservationsResponse.status, 200, "Could not inspect stale Preview test reservations.");
const staleTestReservations = (staleReservationsResponse.body.reservations || []).filter(row =>
  /^090000000(?:0[0-9]|1[01])$/.test(String(row.customer_phone || "")) &&
  ["confirmed"].includes(String(row.status || ""))
);
for (const row of staleTestReservations) {
  const closed = await apiWithTransientRetry("/api/business-reservations", {
    method: "PUT", body: { id: row.id, status: "cancelled" },
  });
  assert.equal(closed.status, 200, "Could not complete a stale automated Preview reservation: " + JSON.stringify(closed.body));
}

const reportBeforeResponse = await api("/api/business-reservations");
assert.equal(reportBeforeResponse.status, 200, "Weekly reservation report read failed: " + JSON.stringify(reportBeforeResponse.body));
const reportBefore = reportBeforeResponse.body.weeklyReport;
assert.ok(reportBefore && /^\d{4}-\d{2}-\d{2}$/.test(reportBefore.weekStart) && /^\d{4}-\d{2}-\d{2}$/.test(reportBefore.weekEnd), "Weekly report date range is missing.");
for (const key of ["total", "pending", "confirmed", "cancelled", "completed", "bookedMinutes"]) {
  assert.ok(Number.isFinite(Number(reportBefore[key])), "Weekly report field is not numeric: " + key);
}
assert.equal(reportBefore.total, reportBefore.pending + reportBefore.confirmed + reportBefore.cancelled + reportBefore.completed, "Weekly report status totals do not reconcile.");

const testId = "qa-manual-" + Date.now().toString(36);
const firstServiceId = testId + "-45";
const secondServiceId = testId + "-20";
const bufferServiceId = testId + "-buffer";
const capacityServiceId = testId + "-capacity";
const disabledServiceId = testId + "-disabled";
const dualServiceId = testId + "-dual";
const resourceAId = testId + "-resource-a";
const resourceBId = testId + "-resource-b";
const resourceCapacityId = testId + "-resource-capacity";
const disabledResourceId = testId + "-resource-disabled";
const dualStaffId = testId + "-staff-dual";
const workstationId = testId + "-workstation";
const wrongWorkstationId = testId + "-wrong-workstation";
const testCategoryId = testId + "-category";
const testMenuItemId = testId + "-menu-action";
const firstServiceName = "QA رزرو ۴۵ دقیقه‌ای " + testId;
const secondServiceName = "QA رزرو ۲۰ دقیقه‌ای " + testId;
const bufferServiceName = "QA آزمون فاصله رزرو " + testId;
const capacityServiceName = "QA ظرفیت هم‌زمان " + testId;
const disabledServiceName = "QA منبع غیرفعال " + testId;
const dualServiceName = "QA پرسنل و ایستگاه هم‌زمان " + testId;
const canEditMenus = initialDataResponse.body.canEditMenus === true;
const canAddTestMenuItem = canEditMenus && (originalData.menuItems || []).length < Number(initialDataResponse.body.maxMenus || 0);
const makeService = (id, name, duration, resourceIds = []) => ({
  id, type: "service", name, description: "Temporary automated Preview acceptance fixture",
  price: "1000", priceUnit: "تومان", available: true, duration: String(duration), capacity: "1",
  category: "", categoryId: "", subcategory: "", image: "", colors: [], resourceIds,
});
const makeResource = (id, name, bufferAfterMinutes = 0, capacity = 1, enabled = true, type = "staff", workstationKind = "") => ({
  id, name, type, workstationKind, enabled, capacity, serviceIds: [],
  bufferBeforeMinutes: 0, bufferAfterMinutes, hours: [], exceptions: [],
});
let reservationIds = [];
const cancelTestReservation = async id => {
  const cancelled = await api("/api/business-reservations", { method: "PUT", body: { id, status: "cancelled" } });
  assert.equal(cancelled.status, 200, "Could not cancel a temporary Preview reservation: " + JSON.stringify(cancelled.body));
  reservationIds = reservationIds.filter(value => value !== id);
};
let dataWasChanged = false;
let cleanupErrors = [];
let primaryError = null;
try {
  const withServices = {
    ...originalData,
    hours: testHours,
    booking: {
      ...(originalData.booking || {}),
      advanceDays: "90",
      resources: [...(originalData.booking?.resources || []), makeResource(resourceAId, "QA منبع الف", 15), makeResource(resourceBId, "QA منبع ب"), makeResource(resourceCapacityId, "QA منبع با ظرفیت دو", 0, 2), makeResource(disabledResourceId, "QA منبع غیرفعال", 0, 1, false), { ...makeResource(dualStaffId, "QA پرسنل دوم"), serviceIds: [dualServiceId], workstationIds: [workstationId] }, { ...makeResource(workstationId, "QA صندلی آرایش", 0, 1, true, "workstation", "chair"), serviceIds: [dualServiceId] }, { ...makeResource(wrongWorkstationId, "QA لاین نامرتبط", 0, 1, true, "workstation", "chair"), serviceIds: [dualServiceId] }],
    },
    catalogCategories: [...(originalData.catalogCategories || []), { id: testCategoryId, name: "دسته منوی آزمایشی", icon: "🧪", image: "" }],
    menuItems: canAddTestMenuItem ? [...(originalData.menuItems || []), { id: testMenuItemId, title: "نمایش دسته آزمایشی", description: "", parent: "", actionType: "catalog_category", sourceType: "catalog_category", sourceId: testCategoryId, sortOrder: 9999, enabled: true }] : (originalData.menuItems || []),
    catalogItems: [
      ...originalData.catalogItems,
      makeService(firstServiceId, firstServiceName, "۴۵ دقیقه", [resourceAId]),
      makeService(secondServiceId, secondServiceName, "۲۰ دقیقه", [resourceBId]),
      makeService(bufferServiceId, bufferServiceName, "۲۰ دقیقه", [resourceAId]),
      makeService(capacityServiceId, capacityServiceName, "۲۰ دقیقه", [resourceCapacityId]),
      makeService(disabledServiceId, disabledServiceName, "۲۰ دقیقه", [disabledResourceId]),
      { ...makeService(dualServiceId, dualServiceName, "۳۰ دقیقه"), resourceRequirements: ["staff", "workstation"], resourceGroups: { staff: [dualStaffId], workstation: [workstationId, wrongWorkstationId] } },
    ],
  };
  dataWasChanged = true;
  const saveServices = await api("/api/business-data", { method: "PUT", body: { businessData: withServices } });
  assert.equal(saveServices.status, 200, "Adding temporary services failed: " + JSON.stringify(saveServices.body));
  const invalidDurationData = { ...withServices, catalogItems: withServices.catalogItems.map(item => item.id === firstServiceId ? { ...item, duration: "0" } : item) };
  const invalidDurationSave = await api("/api/business-data", { method: "PUT", body: { businessData: invalidDurationData } });
  assert.equal(invalidDurationSave.status, 400, "Server must reject service durations below five minutes.");

  let current = await api("/api/business-data");
  assert.equal(current.status, 200);
  assert.equal(String(current.body.businessData.booking?.advanceDays), "90", "Preview fixture must persist its 90-day calendar test horizon.");
  let first = current.body.businessData.catalogItems.find(item => item.id === firstServiceId);
  let second = current.body.businessData.catalogItems.find(item => item.id === secondServiceId);
  if (canAddTestMenuItem) {
    const menuAction = (current.body.businessData.menuItems || []).find(item => item.id === testMenuItemId);
    assert.equal(menuAction?.actionType, "catalog_category", "Typed menu action was not persisted.");
    assert.equal(menuAction?.sourceId, testCategoryId, "Menu action lost its stable category ID.");
  }
  assert.ok((current.body.businessData.catalogCategories || []).some(category => category.id === testCategoryId), "Empty catalog category was not persisted.");
  assert.equal(first?.duration, "45", "New service duration was not persisted.");
  assert.equal(second?.duration, "20", "Different service duration was not persisted.");

  const editedData = {
    ...current.body.businessData,
    catalogItems: current.body.businessData.catalogItems.map(item =>
      item.id === firstServiceId ? { ...item, price: "2000", duration: "60" } : item
    ),
  };
  const editResponse = await api("/api/business-data", { method: "PUT", body: { businessData: editedData } });
  assert.equal(editResponse.status, 200, "Editing service price/duration failed: " + JSON.stringify(editResponse.body));
  current = await api("/api/business-data");
  first = current.body.businessData.catalogItems.find(item => item.id === firstServiceId);
  assert.equal(first?.price, "2000", "Edited service price was not persisted.");
  assert.equal(first?.duration, "60", "Edited service duration was not persisted.");

  const readyForBooking = {
    ...current.body.businessData,
    catalogItems: current.body.businessData.catalogItems.map(item =>
      item.id === firstServiceId ? { ...item, duration: "45" } : item
    ),
  };
  const durationReset = await api("/api/business-data", { method: "PUT", body: { businessData: readyForBooking } });
  assert.equal(durationReset.status, 200, "Restoring test duration failed.");

  const reservationsResponse = await api("/api/business-reservations");
  assert.equal(reservationsResponse.status, 200);
  const reservations = reservationsResponse.body.reservations || [];
  const hours = testHours.filter(day => day.enabled === true && /^([01]\d|2[0-3]):[0-5]\d$/.test(day.open) && /^([01]\d|2[0-3]):[0-5]\d$/.test(day.close));
  assert.ok(hours.length, "No enabled business hours are configured for manual booking.");

  let selected = null;
  const today = localDate(new Date(), timezone);
  for (let offset = 30; offset <= 60 && !selected; offset++) {
    const date = addDays(today, offset);
    const day = hours.find(item => item.day === dayName(date));
    if (!day) continue;
    const opening = timeMinutes(day.open), closing = timeMinutes(day.close);
    for (let minute = opening; minute + 65 <= closing; minute += 15) {
      const time = clockText(minute);
      const start = localDateTimeToUtc(date, time, timezone);
      const end = new Date(start.getTime() + 45 * 60_000);
      if (start.getTime() <= Date.now()) continue;
      const roundTrip = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(start);
      if (roundTrip !== time) continue;
      const overlap = reservations.some(row =>
        ["requested", "confirmed"].includes(row.status) &&
        new Date(row.starts_at).getTime() < end.getTime() &&
        new Date(row.ends_at).getTime() > start.getTime()
      );
      if (!overlap) { selected = { date, time }; break; }
    }
  }
  assert.ok(selected, "Could not find an isolated future 45-minute slot for the Preview test.");

  const availabilityQuery = "?from=" + encodeURIComponent(selected.date) + "&to=" + encodeURIComponent(selected.date) + "&availabilityServiceId=" + encodeURIComponent(capacityServiceId);
  const availabilityBefore = await api("/api/business-reservations" + availabilityQuery);
  assert.equal(availabilityBefore.status, 200, "Calendar availability query failed: " + JSON.stringify(availabilityBefore.body));
  const capacitySlotsBefore = availabilityBefore.body.availability?.[selected.date]?.slots || [];
  const capacitySlotBefore = capacitySlotsBefore.find(slot => Number(slot.remainingCapacity) >= 2);
  assert.ok(capacitySlotBefore, "Calendar must expose a future slot with two remaining capacity units for the QA resource: " + JSON.stringify({ date: selected.date, configuredAdvanceDays: current.body.businessData.booking?.advanceDays, returnedDays: Object.keys(availabilityBefore.body.availability || {}), returnedSlots: capacitySlotsBefore.length, apiError: availabilityBefore.body.error || null }));
  selected.time = capacitySlotBefore.clock;

  const booking = await api("/api/business-reservations", {
    method: "POST",
    body: {
      customerName: "مشتری آزمایشی",
      customerPhone: "09000000000",
      serviceId: firstServiceId,
      date: selected.date,
      time: selected.time,
      notes: "Automated Preview acceptance test; no SMS or channel notification.",
    },
  });
  assert.equal(booking.status, 201, "Manual booking failed: " + JSON.stringify(booking.body));
  const firstReservationId = booking.body.reservation?.id || "";
  if (firstReservationId) reservationIds.push(firstReservationId);
  assert.ok(firstReservationId, "Manual booking response did not include a reservation id.");
  assert.equal(booking.body.reservation?.status, "confirmed", "Manual booking must be immediately confirmed.");
  assert.equal(booking.body.reservation?.service_name, firstServiceName);
  assert.equal(booking.body.reservation?.resource_id, resourceAId, "The service must be assigned to its selected resource.");

  const parallelResourceBooking = await api("/api/business-reservations", {
    method: "POST",
    body: {
      customerName: "مشتری منبع دوم",
      customerPhone: "09000000001",
      serviceId: secondServiceId,
      date: selected.date,
      time: selected.time,
      notes: "Automated Preview independent-resource concurrency test.",
    },
  });
  assert.equal(parallelResourceBooking.status, 201, "Two different resources must be bookable at the same time: " + JSON.stringify(parallelResourceBooking.body));
  const secondReservationId = parallelResourceBooking.body.reservation?.id || "";
  if (secondReservationId) reservationIds.push(secondReservationId);
  assert.equal(parallelResourceBooking.body.reservation?.resource_id, resourceBId);

  const sameResourceBooking = await api("/api/business-reservations", {
    method: "POST",
    body: {
      customerName: "مشتری همان منبع",
      customerPhone: "09000000002",
      serviceId: bufferServiceId,
      date: selected.date,
      time: selected.time,
      notes: "Automated Preview same-resource conflict test.",
    },
  });
  assert.equal(sameResourceBooking.status, 409, "The same resource must reject overlapping bookings even for a different service.");

  const [hour, minute] = selected.time.split(":").map(Number);
  const bufferedStart = hour * 60 + minute + 45;
  const bufferedBooking = await api("/api/business-reservations", {
    method: "POST",
    body: {
      customerName: "مشتری فاصله زمانی",
      customerPhone: "09000000003",
      serviceId: bufferServiceId,
      date: selected.date,
      time: clockText(bufferedStart),
      notes: "Automated Preview resource buffer test.",
    },
  });
  assert.equal(bufferedBooking.status, 409, "Resource post-buffer must prevent an immediately adjacent booking.");
  // Cancel the first two synthetic reservations after the conflict assertions.
  // Cancelled QA bookings release monthly quota and never count as completed customer work.
  await cancelTestReservation(firstReservationId);
  await cancelTestReservation(secondReservationId);

  const dualBooking = await api("/api/business-reservations", {
    method: "POST",
    body: { customerName: "مشتری دو منبع", customerPhone: "09000000005", serviceId: dualServiceId, date: selected.date, time: selected.time, notes: "Automated simultaneous staff and workstation acceptance test." },
  });
  assert.equal(dualBooking.status, 201, "A service requiring both staff and a workstation must be bookable: " + JSON.stringify(dualBooking.body));
  const dualReservationId = dualBooking.body.reservation?.id || "";
  if (dualReservationId) reservationIds.push(dualReservationId);
  assert.deepEqual((dualBooking.body.reservation?.resource_ids || []).sort(), [dualStaffId, workstationId].sort(), "The reservation must persist both the assigned staff and workstation.");
  assert.ok(!(dualBooking.body.reservation?.resource_ids || []).includes(wrongWorkstationId), "A staff member must not be paired with a workstation line that is not assigned to them.");
  const duplicateDualBooking = await api("/api/business-reservations", { method: "POST", body: { customerName: "مشتری تداخل دو منبع", customerPhone: "09000000006", serviceId: dualServiceId, date: selected.date, time: selected.time } });
  assert.equal(duplicateDualBooking.status, 409, "A second booking must be blocked when either required resource is occupied.");
  await cancelTestReservation(dualReservationId);

  const disabledResourceBooking = await api("/api/business-reservations", {
    method: "POST",
    body: { customerName: "مشتری منبع غیرفعال", customerPhone: "09000000004", serviceId: disabledServiceId, date: selected.date, time: selected.time },
  });
  assert.equal(disabledResourceBooking.status, 409, "A service assigned only to disabled resources must not fall back to a virtual default resource.");

  const capacityBookings = [];
  capacityBookings.push(await api("/api/business-reservations", {
    method: "POST",
    body: { customerName: "مشتری ظرفیت ۰", customerPhone: "09000000010", serviceId: capacityServiceId, date: selected.date, time: selected.time },
  }));
  assert.equal(capacityBookings[0].status, 201, "A resource with capacity two must accept the first simultaneous booking.");
  if (capacityBookings[0].body.reservation?.id) reservationIds.push(capacityBookings[0].body.reservation.id);
  const availabilityAfterOne = await api("/api/business-reservations" + availabilityQuery);
  assert.equal(availabilityAfterOne.status, 200, "Calendar availability refresh after first booking failed.");
  const capacitySlotAfterOne = (availabilityAfterOne.body.availability?.[selected.date]?.slots || []).find(slot => slot.clock === selected.time);
  assert.equal(Number(capacitySlotAfterOne?.remainingCapacity), 1, "Calendar must report exactly one remaining capacity unit after the first booking.");
  capacityBookings.push(await api("/api/business-reservations", {
    method: "POST",
    body: { customerName: "مشتری ظرفیت ۱", customerPhone: "09000000011", serviceId: capacityServiceId, date: selected.date, time: selected.time },
  }));
  assert.equal(capacityBookings[1].status, 201, "A resource with capacity two must accept the second simultaneous booking.");
  if (capacityBookings[1].body.reservation?.id) reservationIds.push(capacityBookings[1].body.reservation.id);
  const availabilityAfterTwo = await api("/api/business-reservations" + availabilityQuery);
  assert.equal(availabilityAfterTwo.status, 200, "Calendar availability refresh after full capacity failed.");
  assert.ok(!(availabilityAfterTwo.body.availability?.[selected.date]?.slots || []).some(slot => slot.clock === selected.time), "Calendar must stop advertising a slot after its capacity is exhausted.");
  const capacityOverflow = await api("/api/business-reservations", {
    method: "POST",
    body: { customerName: "مشتری ظرفیت سوم", customerPhone: "09000000012", serviceId: capacityServiceId, date: selected.date, time: selected.time },
  });
  assert.equal(capacityOverflow.status, 409, "A resource must reject bookings beyond its configured capacity.");
  for (const result of capacityBookings) {
    if (result.body.reservation?.id) await cancelTestReservation(result.body.reservation.id);
  }

  const lifecycleBooking = await api("/api/business-reservations", {
    method: "POST",
    body: { customerName: "مشتری چرخه وضعیت", customerPhone: "09000000013", serviceId: firstServiceId, date: selected.date, time: selected.time, notes: "Automated Preview reservation lifecycle test." },
  });
  assert.equal(lifecycleBooking.status, 201, "A fresh reservation must be available for lifecycle testing: " + JSON.stringify(lifecycleBooking.body));
  const lifecycleReservationId = lifecycleBooking.body.reservation?.id || "";
  if (lifecycleReservationId) reservationIds.push(lifecycleReservationId);
  const completeFirst = await api("/api/business-reservations", { method: "PUT", body: { id: lifecycleReservationId, status: "completed" } });
  assert.equal(completeFirst.status, 200, "A confirmed reservation must be markable as completed.");
  reservationIds = reservationIds.filter(value => value !== lifecycleReservationId);
  const reopenCompleted = await api("/api/business-reservations", { method: "PUT", body: { id: lifecycleReservationId, status: "cancelled" } });
  assert.equal(reopenCompleted.status, 409, "A completed reservation must not be reopened or cancelled.");

  const reportAfterResponse = await api("/api/business-reservations");
  assert.equal(reportAfterResponse.status, 200);
  const reportAfter = reportAfterResponse.body.weeklyReport;
  assert.equal(reportAfter.weekStart, reportBefore.weekStart);
  assert.equal(reportAfter.weekEnd, reportBefore.weekEnd);
  assert.equal(reportAfter.total, reportBefore.total, "A booking outside the current week must not change this week's report.");

  const beforeDelete = await api("/api/business-data");
  const withoutFixtures = {
    ...beforeDelete.body.businessData,
    catalogItems: beforeDelete.body.businessData.catalogItems.filter(item => ![firstServiceId, secondServiceId, bufferServiceId, capacityServiceId, disabledServiceId, dualServiceId].includes(item.id)),
    catalogCategories: (beforeDelete.body.businessData.catalogCategories || []).filter(category => category.id !== testCategoryId),
    menuItems: (beforeDelete.body.businessData.menuItems || []).filter(item => item.id !== testMenuItemId),
  };
  const deleteResponse = await api("/api/business-data", { method: "PUT", body: { businessData: withoutFixtures } });
  assert.equal(deleteResponse.status, 200, "Deleting temporary services failed: " + JSON.stringify(deleteResponse.body));
  const afterDelete = await api("/api/business-data");
  assert.equal(afterDelete.status, 200);
  assert.ok(!(afterDelete.body.businessData.catalogItems || []).some(item => [firstServiceId, secondServiceId, bufferServiceId, capacityServiceId, disabledServiceId, dualServiceId].includes(item.id)), "Deleted services are still present.");

  console.log(JSON.stringify({
    result: "passed",
    serviceCreate: "passed",
    serviceEditPriceAndDuration: "passed",
    serviceDelete: "passed",
    serviceDurations: [45, 20],
    resourceAssignment: "passed",
    simultaneousStaffAndWorkstation: dualBooking.status,
    dualResourceConflict: duplicateDualBooking.status,
    typedMenuAction: canAddTestMenuItem ? "passed" : "skipped (Preview menu quota is full or menu builder entitlement unavailable)",
    parallelResources: parallelResourceBooking.status,
    sameResourceConflict: sameResourceBooking.status,
    resourceBufferConflict: bufferedBooking.status,
    disabledResourceBlocked: disabledResourceBooking.status,
    resourceCapacityTwo: capacityBookings.map(result => result.status),
    calendarAvailability: { before: Number(capacitySlotBefore.remainingCapacity), afterOne: Number(capacitySlotAfterOne.remainingCapacity), exhausted: !(availabilityAfterTwo.body.availability?.[selected.date]?.slots || []).some(slot => slot.clock === selected.time) },
    capacityOverflow: capacityOverflow.status,
    reservationLifecycle: { complete: completeFirst.status, reopenCompleted: reopenCompleted.status },
    weeklyReport: "passed",
    manualBooking: booking.body.reservation.status,
    testDate: selected.date,
    externalNotifications: false,
  }, null, 2));
} catch (error) {
  primaryError = error;
} finally {
  for (const reservationId of reservationIds) {
    const finish = await apiWithTransientRetry("/api/business-reservations", {
      method: "PUT",
      body: { id: reservationId, status: "cancelled" },
    });
    if (finish.status !== 200) cleanupErrors.push(new Error("Could not cancel temporary Preview reservation (HTTP " + finish.status + ", " + finish.contentType + "): " + JSON.stringify(finish.body)));
  }
  if (dataWasChanged) {
    const restore = await apiWithTransientRetry("/api/business-data", { method: "PUT", body: { businessData: originalData } });
    if (restore.status !== 200) cleanupErrors.push(new Error("Could not restore original Preview business data (HTTP " + restore.status + ", " + restore.contentType + "): " + JSON.stringify(restore.body)));
    else {
      const verify = await api("/api/business-data");
      const finalData = verify.body?.businessData || {};
      const remainingQa = [
        ...(finalData.catalogItems || []),
        ...(finalData.catalogCategories || []),
        ...(finalData.menuItems || []),
        ...(finalData.booking?.resources || []),
      ].some(isQaFixture);
      if (verify.status !== 200 || remainingQa) {
        cleanupErrors.push(new Error("Temporary service fixtures remained after cleanup (HTTP " + verify.status + ")."));
      }
    }
  }
}
if (primaryError && cleanupErrors.length) throw new AggregateError([primaryError, ...cleanupErrors], "Reservation acceptance test failed and cleanup also reported errors.");
if (primaryError) throw primaryError;
if (cleanupErrors.length) throw new AggregateError(cleanupErrors, "Reservation acceptance cleanup failed.");
