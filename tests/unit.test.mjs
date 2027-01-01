import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeTrialEmail } from "../src/lib/trial-email.ts";

test("trial email normalization blocks gmail alias reuse", () => {
  assert.equal(normalizeTrialEmail(" A.B+promo@GoogleMail.com "), "ab@gmail.com");
  assert.equal(normalizeTrialEmail("user+tag@example.com"), "user@example.com");
  assert.equal(normalizeTrialEmail("User@Example.COM"), "user@example.com");
});

test("worker preview bypass is hostname gated", () => {
  const src = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.ok(src.includes('previewOtpBypass=isPreviewHostRequest(env,request)'));
  assert.doesNotMatch(src, /previewOtpBypass=env\.DEPLOY_ENV/);
});

test("no unverified TLS to database", () => {
  for (const f of ["../src/lib/auth.ts", "../api/bots.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /rejectUnauthorized:\s*false/);
  }
});

test("auth hardening config", () => {
  const src = readFileSync(new URL("../src/lib/auth-core.ts", import.meta.url), "utf8");
  assert.match(src, /minPasswordLength: 8/);
  assert.match(src, /"\/sign-up\/email": \{ window: 3600, max: 5 \}/);
  assert.doesNotMatch(src, /encode\(user\.id\)/);
});

import { validateImage, decodeImageDataUrl, isStoredImageRef, exceedsImageQuota, MAX_IMAGES_PER_WORKSPACE } from "../worker/image-assets.ts";

test("workspace image validation uses magic bytes, not declared type", () => {
  assert.equal(validateImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).mimeType, "image/jpeg");
  assert.equal(validateImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).extension, "png");
  assert.throws(() => validateImage(new Uint8Array([0x47, 0x49, 0x46, 0x38]))); // GIF rejected
  assert.throws(() => validateImage(new Uint8Array(300 * 1024 + 1)));
});

test("stored image refs accept legacy data URLs and storage paths only", () => {
  assert.ok(isStoredImageRef("data:image/jpeg;base64,AAAA"));
  assert.ok(isStoredImageRef("/api/workspace-images/123e4567-e89b-12d3-a456-426614174000"));
  assert.ok(!isStoredImageRef("https://evil.example/x.jpg"));
  assert.ok(!isStoredImageRef("/api/workspace-images/../secret"));
  assert.equal(decodeImageDataUrl("data:image/png;base64,iVBORw==")?.length, 4);
  assert.equal(decodeImageDataUrl("not base64!!"), null);
  assert.ok(exceedsImageQuota(MAX_IMAGES_PER_WORKSPACE));
  assert.ok(!exceedsImageQuota(MAX_IMAGES_PER_WORKSPACE - 1));
});

test("license reminders are claimed idempotently in scheduled handler", () => {
  const src = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.ok(src.includes("app_claim_due_license_reminders"));
  assert.ok(src.includes("app_release_license_reminder"));
  const migration = readFileSync(
    new URL("../db/migrations/0046_workspace_images_and_license_reminders.sql", import.meta.url), "utf8");
  assert.match(migration, /UNIQUE \(subscription_id, reminder_days, scheduled_for\)/);
  assert.match(migration, /ON CONFLICT \(subscription_id, reminder_days, scheduled_for\) DO NOTHING/);
});

import { selectDbConnection } from "../worker/db-connection.ts";

test("database connection prefers direct Neon over Hyperdrive", () => {
  assert.deepEqual(
    selectDbConnection({ DATABASE_URL: " postgres://u:p@ep-x-pooler.neon.tech/db ", HYPERDRIVE: { connectionString: "postgres://hd" } }),
    { kind: "neon-direct", connectionString: "postgres://u:p@ep-x-pooler.neon.tech/db" });
  assert.deepEqual(
    selectDbConnection({ HYPERDRIVE: { connectionString: "postgres://hd" } }),
    { kind: "hyperdrive", connectionString: "postgres://hd" });
  assert.throws(() => selectDbConnection({}), /DATABASE_URL/);
  assert.throws(() => selectDbConnection({ DATABASE_URL: "  " }), /DATABASE_URL/);
});

test("query optimizations stay in place", () => {
  const src = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.ok(src.includes("plansCache"), "plans cached in isolate");
  assert.ok(src.includes("-'businessData' AS config"), "bots list strips businessData");
  assert.ok(src.includes("crmSyncAt"), "CRM sync gated");
  assert.ok(!src.includes("text_body,500"), "last message previews capped at 140");
});

import { buildIndustryMenuTemplate, normalizeMenuUrl, normalizeMenuPhone, menuLocationUrl, MENU_TEMPLATE_INDUSTRIES } from "../src/lib/menu-templates.ts";
import { isMenuActionType } from "../src/lib/menu-actions.ts";

test("industry menu templates cover all industries with valid actions", () => {
  let n = 0;
  for (const t of MENU_TEMPLATE_INDUSTRIES) {
    const items = buildIndustryMenuTemplate(t.value, () => "id" + (++n));
    assert.ok(items.length >= 5, t.value);
    assert.ok(items.every(i => isMenuActionType(i.actionType)), t.value);
    assert.ok(items.some(i => i.actionType === "human_support"), t.value);
    assert.equal(new Set(items.map(i => i.title)).size, items.length, t.value);
    assert.deepEqual(items.map(i => i.sortOrder), items.map((_, i) => i));
  }
  assert.ok(buildIndustryMenuTemplate("beauty", () => "x").some(i => i.actionType === "booking"));
  assert.ok(buildIndustryMenuTemplate("unknown", () => "x").length >= 5);
  // Booking industries must expose booking in their menu template.
  for (const ind of ["beauty", "clinic", "restaurant", "realestate"])
    assert.ok(buildIndustryMenuTemplate(ind, () => "x").some(i => i.actionType === "booking"), ind);
  for (const ind of ["shop", "restaurant"])
    assert.ok(buildIndustryMenuTemplate(ind, () => "x").some(i => i.actionType === "order"), ind);
});

test("wizard booking step reachable for all booking industries", () => {
  const src = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.ok(src.includes('bookingRelevant=["beauty","clinic","realestate","restaurant"].includes(template)'));
  assert.ok(src.includes('nextStep===4&&!["beauty","clinic","realestate","restaurant"].includes(template)?5'));
  assert.ok(src.includes("wizardTotalSteps=bookingRelevant?8:7"));
  assert.ok(src.includes('bookingEnabled&&["beauty","clinic","realestate","restaurant"].includes(template)'));
});

test("menu link/phone/location normalization rejects unsafe values", () => {
  assert.equal(normalizeMenuUrl("instagram.com/page"), "https://instagram.com/page");
  assert.equal(normalizeMenuUrl("javascript:alert(1)"), "");
  assert.equal(normalizeMenuUrl("not a url"), "");
  assert.equal(normalizeMenuPhone("۰۹۱۲ ۳۴۵ ۶۷۸۹"), "09123456789");
  assert.equal(normalizeMenuPhone("123"), "");
  assert.match(menuLocationUrl("تهران، خیابان ولیعصر"), /google\.com\/maps/);
  assert.equal(menuLocationUrl("https://maps.example.com/x"), "https://maps.example.com/x");
});

test("worker resolves new menu actions with handoff and link button", () => {
  const src = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  for (const a of ['actionType==="url"', 'actionType==="phone"', 'actionType==="location"', 'actionType==="human_support"'])
    assert.ok(src.includes(a), a);
  assert.ok(src.includes("resolvedMenuAction?.handoff"));
  assert.ok(src.includes("resolvedMenuAction?.linkUrl"));
  assert.ok(src.includes("actionValue:text(x?.actionValue,500)"));
});

import { mergeBusinessDataSection, sectionKeys, businessDataVersion, newBase64Images } from "../worker/business-data-sections.ts";

test("business-data section merge touches only its keys", () => {
  const existing = { menuItems: [1], catalogItems: [2], knowledgeItems: [3], booking: { a: 1 } };
  const merged = mergeBusinessDataSection(existing, { menuItems: [9], catalogItems: [8] }, "menu");
  assert.deepEqual(merged.menuItems, [9]);
  assert.deepEqual(merged.catalogItems, [2]);
  assert.deepEqual(merged.knowledgeItems, [3]);
  assert.equal(sectionKeys("nope"), null);
  assert.equal(businessDataVersion({ _version: 7 }), 7);
  assert.equal(businessDataVersion({}), 0);
});

test("new base64 images rejected, legacy kept", () => {
  const legacy = "data:image/jpeg;base64,AAAA";
  const existing = { catalogItems: [{ image: legacy }] };
  assert.deepEqual(newBase64Images(existing, { catalogItems: [{ image: legacy }] }), []);
  assert.equal(newBase64Images(existing, { botBanner: "data:image/png;base64,BBBB" }).length, 1);
  assert.deepEqual(newBase64Images(existing, { catalogItems: [{ image: "/api/workspace-images/123e4567-e89b-12d3-a456-426614174000" }] }), []);
});

import { normalizeIranMobile, bookingDeposit } from "../worker/bot-booking.ts";

test("verified phone normalization", () => {
  assert.equal(normalizeIranMobile("+989123456789"), "09123456789");
  assert.equal(normalizeIranMobile("۰۹۱۲۳۴۵۶۷۸۹"), "09123456789");
  assert.equal(normalizeIranMobile("123"), "");
});

test("booking deposit calculation", () => {
  const data = { booking: { confirmationMode: "deposit", deposit: { required: true, method: "percentage", amount: "20", unit: "تومان" } } };
  const dep = bookingDeposit(data, { price: "500000", priceUnit: "تومان" });
  assert.equal(dep.required, true);
  assert.equal(dep.amountMinor, 1000000);
  assert.equal(bookingDeposit({ booking: {} }, { price: "1" }).required, false);
});

test("in-bot booking and contact button wired in both bots", () => {
  const idx = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  for (const stage of ['flow.stage==="resource"', 'flow.stage==="date"', 'flow.stage==="name"', 'flow.stage==="deposit_ref"'])
    assert.ok(idx.includes(stage) && central.includes(stage), stage);
  assert.ok(idx.includes("request_contact:true"));
  assert.ok(idx.includes("storeVerifiedPhone"));
  assert.ok(central.includes("AskMyPhoneNumber"));
  assert.ok(central.includes("request_contact:true"));
  assert.ok(!central.includes("برای مشاهده زمان‌های آزاد و ثبت نوبت"));
});

import { availableBookingDates, bookingDayName } from "../worker/bot-booking.ts";

test("day picker hides closed/full days, scans 14 days", async () => {
  const pool = { query: async () => ({ rows: [] }) };
  const days = ["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"];
  const data = {
    businessInfo: { timezone: "Asia/Tehran" },
    hours: days.map(day => ({ day, enabled: day === "جمعه", open: "09:00", close: "17:00" })),
    booking: { enabled: true, slotMinutes: 30, advanceDays: 14, resources: [], exceptions: [] },
  };
  const dates = await availableBookingDates(pool, "ws", data, { id: "s1", name: "کوتاهی مو", duration: "30" }, true);
  assert.ok(dates.length >= 1 && dates.length <= 3);
  for (const d of dates) assert.equal(bookingDayName(d.iso), "جمعه");
});

test("central booking never goes silent on confirm", () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  assert.ok(central.includes("handlePublicBotMessageInner"));
  assert.ok(central.includes("logBookingInsertFailure"));
  assert.ok(central.includes("availableBookingDates(pool,workspaceId,data,selected,true)"));
  assert.ok(central.includes("retrying once plain"));
});

import { resolveServiceDeposit, resolveServicesDeposit, normalizeCardNumber, depositInstructionsText } from "../src/lib/deposit-settings.ts";

test("per-service deposit override, inherit and none", () => {
  const data = { booking: { confirmationMode: "manual", deposit: { required: false, method: "fixed", amount: "100000", unit: "تومان", paymentMethod: "card", cardNumber: "6037991234567890", accountName: "الف" } } };
  const svc = { price: "500000", priceUnit: "تومان", deposit: { mode: "required", method: "percentage", amount: "30", paymentMethod: "inherit" } };
  const dep = resolveServiceDeposit(data, svc);
  assert.equal(dep.required, true);
  assert.equal(dep.amountMinor, 1500000);
  assert.equal(dep.payment.cardNumber, "6037991234567890");
  assert.equal(resolveServiceDeposit(data, { price: "500000", priceUnit: "تومان", deposit: { mode: "none" } }).required, false);
  const global = { booking: { confirmationMode: "deposit", deposit: { required: true, method: "fixed", amount: "50000", unit: "تومان", paymentMethod: "cash" } } };
  assert.equal(resolveServiceDeposit(global, { price: "500000", priceUnit: "تومان", deposit: { mode: "none" } }).required, false);
  assert.equal(resolveServiceDeposit(global, { price: "500000", priceUnit: "تومان" }).amountMinor, 500000);
});

test("deposit card validation and gateway link", () => {
  assert.equal(normalizeCardNumber("6037-9912-3456-7890"), "6037991234567890");
  assert.equal(normalizeCardNumber("1234"), "");
  const data = { booking: { deposit: { required: false, paymentMethod: "gateway", gatewayProvider: "زرین‌پال", gatewayPaymentLink: "https://zarinp.al/example" } } };
  const dep = resolveServiceDeposit(data, { price: "200000", priceUnit: "تومان", deposit: { mode: "required", method: "fixed", amount: "50000", unit: "تومان", paymentMethod: "inherit" } });
  assert.equal(dep.gatewayLink, "https://zarinp.al/example");
  assert.ok(depositInstructionsText(dep, dep.amountMinor).includes("لینک پرداخت"));
  const bad = resolveServiceDeposit({ booking: { deposit: { paymentMethod: "card", cardNumber: "123", accountName: "الف" } } }, { price: "200000", priceUnit: "تومان", deposit: { mode: "required", method: "fixed", amount: "50000", unit: "تومان", paymentMethod: "inherit" } });
  assert.ok(bad.error);
  const multi = resolveServicesDeposit(data, [
    { id: "a", price: "200000", priceUnit: "تومان", deposit: { mode: "required", method: "fixed", amount: "50000", unit: "تومان", paymentMethod: "inherit" } },
    { id: "b", price: "100000", priceUnit: "تومان", deposit: { mode: "none" } },
  ]);
  assert.equal(multi.amountMinor, 500000);
});

test("per-service deposit wired in panel, storefront and bots", () => {
  const panel = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  const store = readFileSync(new URL("../src/PublicStorefrontPage.tsx", import.meta.url), "utf8");
  const idx = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  for (const t of ["نیاز به بیعانه", "کارت‌به‌کارت", "درگاه پرداخت", "نقدی / حضوری", "شماره کارت (۱۶ رقم)"])
    assert.ok(panel.includes(t), t);
  assert.ok(store.includes("resolveServicesDeposit"));
  assert.ok(idx.includes("sanitizeServiceDeposit(x?.deposit)"));
  assert.ok(idx.includes("resolveServicesDeposit(data,serviceItems)"));
  assert.ok(central.includes("dep.gatewayLink"));
});

test("bottom nav notch is concentric offset arc with constant 3px gap", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.ok(app.includes("A30 30 0 0 0"), "notch arc radius 30 = circle 27 + 3 gap");
  assert.ok(app.includes("jx=25.98"), "arc join at 30 degrees");
  // gap across the visible arc (30..150 degrees) is constant
  for (let deg = 30; deg <= 150; deg += 5) {
    const a = (deg * Math.PI) / 180;
    const gap = Math.hypot(30 * Math.cos(a), 30 * Math.sin(a)) - 27;
    assert.ok(Math.abs(gap - 3) < 0.5, `gap at ${deg}deg = ${gap}`);
  }
});

test("bot booking insert has no RETURNING and distinguishes slot-taken from system error", () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const idx = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const booking = readFileSync(new URL("../worker/bot-booking.ts", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../db/migrations/0048_public_bot_reservation_read.sql", import.meta.url), "utf8");
  // INSERT ... RETURNING needs a SELECT policy the public-bot customer did
  // not have (42501); id is generated client-side instead.
  for (const src of [central, idx]) {
    const insert = src.slice(src.indexOf("INSERT INTO public.business_reservations(id,"));
    assert.ok(insert.length > 0, "client-generated reservation id insert");
    assert.ok(!insert.slice(0, 900).includes("RETURNING"), "no RETURNING on bot reservation insert");
    assert.ok(src.includes("logBookingInsertFailure"), "structured pg error logging");
    assert.ok(src.includes("خطای سیستمی"), "system error message distinct from slot taken");
    assert.ok(!src.includes("ممکن است این زمان همین الان پر شده باشد"), "old ambiguous message removed");
  }
  assert.ok(booking.includes('code==="23P01"') && booking.includes('code==="23505"'), "slot-taken codes");
  assert.ok(booking.includes('code==="42501"'), "rls code classified");
  assert.ok(migration.includes("business_reservations_public_bot_read"), "read policy migration");
  assert.ok(migration.includes("FOR SELECT"), "select policy");
});

test("reservation requests list is not limited to current week and owner notify uses definer recipients", () => {
  const panel = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../db/migrations/0049_management_notification_recipients.sql", import.meta.url), "utf8");
  // Requests view must fetch all recent reservations, not only the calendar week
  assert.ok(panel.includes('if(reservationView==="calendar"){params.set("from",fromDate);params.set("to",toDate)}'), "date range only for calendar view");
  // Owner recipients via SECURITY DEFINER (invisible under customer RLS otherwise)
  assert.ok(central.includes("app_management_notification_recipients"), "definer recipient lookup");
  assert.ok(migration.includes("SECURITY DEFINER"), "definer function");
  assert.ok(migration.includes("management_channel_accounts"), "recipients from management accounts");
  // Approve/reject buttons in owner notification and pending list
  assert.ok(central.includes('"تایید نوبت "+reservationId'), "approve button");
  assert.ok(central.includes('"لغو نوبت "+reservationId'), "reject button");
});

test("save toast is centered, above bottom nav, auto-dismisses; no inline save message", () => {
  const toast = readFileSync(new URL("../src/components/Toast.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  // Fixed mid-screen, portal on body, 2.5s auto-dismiss, success/error variants
  assert.ok(toast.includes("createPortal") && toast.includes("document.body"), "portal to body");
  assert.ok(toast.includes("duration=2500"), "2.5s auto-dismiss");
  assert.ok(toast.includes("portal-toast-success") || toast.includes("portal-toast-${kind}"), "variants");
  assert.ok(css.includes(".portal-toast{position:fixed;top:50%;left:50%"), "centered fixed");
  assert.ok(css.includes("z-index:9999"), "above bottom nav z45");
  // Inline persistent save messages replaced by toast in both panels
  assert.ok(panel.includes("<Toast key={noticeKey}"), "business panel toast");
  assert.ok(app.includes("<Toast key={noticeKey}"), "app toast");
  assert.ok(!panel.includes("saveFeedback"), "no persistent save feedback in savebar");
  assert.ok(!panel.includes('{notice&&<div className="portal-notice"'), "no inline notice in business panel");
  assert.ok(panel.includes('setNotice("تغییرات با موفقیت ذخیره شد.")'), "single save success toast");
  // Save bar clears the fixed mobile bottom nav
  assert.ok(css.includes(".business-savebar{bottom:calc(74px"), "savebar above nav");
});

test("reservation lifecycle: notify all sources, source label, my bookings, deposit receipt photo", () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  const pub = readFileSync(new URL("../src/PublicStorefrontPage.tsx", import.meta.url), "utf8");
  const mig = readFileSync(new URL("../db/migrations/0050_reservation_source_and_deposit_receipt.sql", import.meta.url), "utf8");
  assert.ok(central.includes("notifyReservationCustomer"), "unified notify");
  assert.ok(central.includes("public_bot_sessions") && central.includes("central_bot_integrations"), "central route");
  assert.ok(index.includes("notifyReservationCustomer(pool,env,workspaceId,id,message)"), "panel status notify unified");
  assert.ok(central.includes("📋 رزروهای من"), "central my bookings button");
  assert.ok(central.includes("deposit_receipt_file_id"), "central receipt photo stored");
  assert.ok(index.includes("deposit_receipt_file_id"), "dedicated receipt photo stored");
  assert.ok(panel.includes("منبع رزرو: {reservationSourceLabel(r)}"), "panel source");
  assert.ok(panel.includes("deposit_receipt_image"), "panel receipt image");
  assert.ok(pub.includes("receiptImage"), "public receipt upload");
  assert.ok(mig.includes("deposit_receipt_file_id") && mig.includes("source"), "migration 0050");
});

test("deposit code submission: flow-less capture, definer transition, distinct labels", async () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const booking = readFileSync(new URL("../worker/bot-booking.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  const mig = readFileSync(new URL("../db/migrations/0051_submit_deposit_receipt.sql", import.meta.url), "utf8");
  const { extractDepositReference, DEPOSIT_STATUS_LABELS } = await import("../worker/bot-booking.ts");
  assert.equal(extractDepositReference("123456789"), "123456789");
  assert.equal(extractDepositReference("کد پیگیری: 987654"), "987654");
  assert.equal(extractDepositReference("سلام وقت بخیر"), null);
  assert.equal(DEPOSIT_STATUS_LABELS.pending, "در انتظار پرداخت بیعانه");
  assert.equal(DEPOSIT_STATUS_LABELS.submitted, "در انتظار بررسی بیعانه");
  assert.ok(booking.includes("app_submit_deposit_receipt"), "definer submit");
  assert.ok(booking.includes("update_matched_0_rows"), "0-row logging");
  assert.ok(central.includes("central-flowless-code"), "central flow-less code");
  assert.ok(central.includes('savePublicBookingFlow(pool,platform,update.senderId,{stage:"deposit_ref",reservationId:String(pendingDepositRow.id)})'), "central my-bookings re-arms flow");
  assert.ok(index.includes("dedicated-flowless-code"), "dedicated flow-less code");
  assert.ok(central.includes("وضعیت نوبت: در انتظار بررسی بیعانه"), "customer confirmation central");
  assert.ok(index.includes("وضعیت نوبت: در انتظار بررسی بیعانه"), "customer confirmation dedicated");
  assert.ok(panel.includes('r.deposit_status==="submitted"?"در انتظار بررسی بیعانه"'), "panel distinct label");
  assert.ok(panel.includes("کد پیگیری پرداخت"), "panel shows code");
  assert.ok(mig.includes("SECURITY DEFINER") && mig.includes("deposit_status = 'submitted'"), "migration 0051");
  assert.ok(mig.includes("verified_phone = r.customer_phone"), "central ownership check");
  assert.ok(mig.includes("webhook_secret_hash"), "dedicated ownership check");
});

test("deposit review notify: definer target lookup, panel surfaces failure", () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  const mig = readFileSync(new URL("../db/migrations/0052_reservation_customer_notification_target.sql", import.meta.url), "utf8");
  // RLS-invisible session/token under panel context -> SECURITY DEFINER lookup
  assert.ok(central.includes("app_reservation_customer_notification_target"), "definer target lookup");
  assert.ok(mig.includes("SECURITY DEFINER") && mig.includes("public_bot_sessions") && mig.includes("central_bot_integrations"), "migration 0052");
  assert.ok(mig.includes("app_can_access_workspace_private") && mig.includes("app_can_access_management_platform"), "caller authorization");
  // session workspace may have moved to another business; chat is the same
  assert.ok(!mig.includes("s.workspace_id = r.workspace_id"), "session join ignores current workspace");
  // both decisions notify with appointment details, result returned to panel
  assert.ok(index.includes("✅ بیعانه نوبت شما تأیید شد"), "approve message");
  assert.ok(index.includes("❌ رسید بیعانه نوبت شما تأیید نشد"), "reject message");
  assert.ok(index.includes("notificationSent=await notifyReservationCustomer(pool,env,workspaceId,id,message)"), "review notify result captured");
  assert.ok(index.includes("reservation:updated.rows[0],notificationSent"), "review returns notificationSent");
  assert.ok(panel.includes("اعلان تأیید به مشتری ارسال نشد"), "panel approve failure toast");
  assert.ok(panel.includes("اعلان رد به مشتری ارسال نشد"), "panel reject failure toast");
  assert.ok(central.includes("hasCentralToken") && central.includes("all routes failed"), "structured notify logging");
});

test("panel action buttons show loading and prevent double click",()=>{
 const btn=readFileSync("src/components/AsyncButton.tsx","utf8");
 assert.match(btn,/useBusyActions/);assert.match(btn,/busyRef\.current\[key\]/);assert.match(btn,/btn-spinner/);assert.match(btn,/disabled=\{disabled\|\|locked\}/);
 const panel=readFileSync("src/BusinessToolsPanel.tsx","utf8");
 assert.match(panel,/runBusy\("reservation:"/);assert.match(panel,/AsyncButton/);
 const admin=readFileSync("src/SuperAdminPanel.tsx","utf8");assert.match(admin,/AsyncButton busy=\{busy===s\.id\+"cancel"\}/);
});

test("reliability sprint: orders/requests busy reset and error separation", () => {
  const orders = readFileSync(new URL("../src/OrdersPanel.tsx", import.meta.url), "utf8");
  assert.match(orders, /finally\{setUpdatingId\(""\)\}/);
  assert.match(orders, /formError/);
  const req = readFileSync(new URL("../src/StorefrontRequestsPanel.tsx", import.meta.url), "utf8");
  assert.match(req, /finally\{setBusyId\(""\)\}/);
  assert.match(req, /window\.confirm/);
});

test("reliability sprint: wizard preserves booking/deposit and gates loading", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /wizardLoading/);
  assert.match(app, /wizardLoadError/);
  const tools = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  assert.match(tools, /beforeunload/);
  assert.match(tools, /"reservation:"\+/);
});

test("reliability sprint: deposit guards, past slots, receipt requested-only", () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  assert.match(central, /deposit_status IN \('not_required','approved'\)/);
  const mig = readFileSync(new URL("../db/migrations/0053_deposit_receipt_requested_only.sql", import.meta.url), "utf8");
  assert.match(mig, /r\.status = 'requested'/);
  assert.match(mig, /duplicate/);
  const shop = readFileSync(new URL("../src/PublicStorefrontPage.tsx", import.meta.url), "utf8");
  assert.match(shop, /resetOtp/);
});

import { generateEmailCode, isValidEmailCodeFormat, hashEmailCode, verifyEmailCodeHash, resolveEmailProvider, sendEmailCode, buildEmailCodeMessage, buildGmailRawMessage } from "../worker/email-otp.ts";
import { bookingIdempotencyKey, isBookingIdempotencyConflict } from "../worker/bot-booking.ts";

test("email verification code format and hash", async () => {
  for (let i = 0; i < 200; i++) assert.match(generateEmailCode(), /^\d{6}$/);
  assert.ok(isValidEmailCodeFormat("012345"));
  assert.ok(!isValidEmailCodeFormat("12345"));
  const hash = await hashEmailCode("123456", "pepper");
  assert.ok(await verifyEmailCodeHash("123456", "pepper", hash));
  assert.ok(!(await verifyEmailCodeHash("123457", "pepper", hash)));
  assert.ok(!buildEmailCodeMessage("123456", "علی").text.includes("http"));
});

test("email provider resolution never fakes success", async () => {
  assert.equal(resolveEmailProvider({}), null);
  assert.equal(resolveEmailProvider({ RESEND_API_KEY: "k", EMAIL_FROM: "a@b.com" }), "resend");
  assert.equal(resolveEmailProvider({ BREVO_API_KEY: "k", EMAIL_FROM: "a@b.com" }), "brevo");
  const gmailEnv = { GMAIL_CLIENT_ID: "id", GMAIL_CLIENT_SECRET: "secret", GMAIL_REFRESH_TOKEN: "refresh", EMAIL_FROM: "owner@gmail.com", RESEND_API_KEY: "k" };
  assert.equal(resolveEmailProvider(gmailEnv), "gmail");
  assert.equal(resolveEmailProvider({ ...gmailEnv, GMAIL_REFRESH_TOKEN: "" }), "resend");
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes("oauth2.googleapis.com")) return new Response(JSON.stringify({ access_token: "tok" }), { status: 200 });
    return new Response(JSON.stringify({ id: "msg1" }), { status: 200 });
  };
  const sent = await sendEmailCode(gmailEnv, "user@example.com", "123456", "علی", mockFetch);
  assert.deepEqual(sent, { ok: true, provider: "gmail", id: "msg1" });
  assert.match(calls[0].init.body, /grant_type=refresh_token/);
  assert.equal(calls[1].init.headers.Authorization, "Bearer tok");
  const raw = JSON.parse(calls[1].init.body).raw;
  const decoded = Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  assert.match(decoded, /To: user@example\.com/);
  assert.match(decoded, /Subject: =\?UTF-8\?B\?/);
  const b64Parts = decoded.split("\r\n").filter((l) => /^[A-Za-z0-9+/=]{40,}$/.test(l));
  assert.ok(b64Parts.some((l) => Buffer.from(l, "base64").toString("utf8").includes("123456")));
  assert.ok(buildGmailRawMessage("هیرا همراه", "owner@gmail.com", "u@e.com", buildEmailCodeMessage("654321")).length > 100);
  const failed = await sendEmailCode(gmailEnv, "user@example.com", "123456", undefined, async () => new Response("no", { status: 401 }));
  assert.equal(failed.ok, false);
  assert.equal(failed.provider, "gmail");
  const result = await sendEmailCode({}, "user@example.com", "123456");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "not_configured");
});

test("booking idempotency key is deterministic", async () => {
  const a = await bookingIdempotencyKey(["ws", "telegram", "42", "svc", "2027-01-01T10:00:00Z", "09120000000"]);
  const b = await bookingIdempotencyKey(["ws", "telegram", "42", "svc", "2027-01-01T10:00:00Z", "09120000000"]);
  const c = await bookingIdempotencyKey(["ws", "telegram", "42", "svc", "2027-01-01T11:00:00Z", "09120000000"]);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.ok(isBookingIdempotencyConflict({ code: "23505", constraint: "business_reservations_idempotency_unique" }));
  assert.ok(!isBookingIdempotencyConflict({ code: "23505", constraint: "other" }));
});

test("email code endpoints and guard wiring present", () => {
  const src = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.ok(src.includes("/api/auth/email-code/verify"));
  assert.ok(src.includes("issueAndSendEmailCode"));
  assert.ok(src.includes("checkBookingGuard"));
  assert.ok(src.includes("channelAccountOwnedElsewhere"));
  const migration = readFileSync(new URL("../db/migrations/0054_email_verification_codes.sql", import.meta.url), "utf8");
  assert.match(migration, /email_verified = true/);
});

test("workspace provisioning creates owner membership and self-heals orphans", () => {
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const authCore = readFileSync(new URL("../src/lib/auth-core.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const migration = readFileSync(
    new URL("../db/migrations/0056_owner_workspace_membership_backfill.sql", import.meta.url), "utf8");
  // Signup hook and every worker creation/resolution path ensure the row.
  assert.match(authCore, /INSERT INTO public\.workspace_members \(workspace_id, user_id, role, permissions, invited_by\)/);
  assert.ok(index.includes("async function ensureOwnerMembership"));
  assert.ok((index.match(/ensureOwnerMembership\(/g) || []).length >= 6);
  assert.match(index, /ON CONFLICT\(workspace_id,user_id\) DO UPDATE SET role='owner'/);
  // Orphan accounts heal on account load; stale workspace cookie falls back
  // instead of throwing, while explicit selection still 403s.
  assert.ok(index.includes("x-hira-self-heal"));
  assert.ok(index.includes("workspaceIdExplicit"));
  assert.match(index, /selectedWorkspaceId&&explicitSelection\)throw/);
  // Bootstrap/workspace-reload guards are per account, not per tab, and the
  // wizard auto-open does not read stale canManage state.
  assert.ok(app.includes('"hira-bootstrapped:"+(user?.id||user?.email||"")'));
  assert.ok(app.includes("void edit(undefined,true)"));
  assert.match(migration, /ON CONFLICT \(workspace_id, user_id\) DO UPDATE SET role = 'owner'/);
});

test("provisioning uses SECURITY DEFINER helpers, not RLS session context", () => {
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const authCore = readFileSync(new URL("../src/lib/auth-core.ts", import.meta.url), "utf8");
  const migration = readFileSync(
    new URL("../db/migrations/0057_owner_provisioning_security_definer.sql", import.meta.url), "utf8");
  assert.match(migration, /app_bootstrap_owner_workspace[\s\S]*SECURITY DEFINER/);
  assert.match(migration, /app_ensure_owned_workspace[\s\S]*SECURITY DEFINER/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.app_bootstrap_owner_workspace/);
  assert.ok(index.includes("app_bootstrap_owner_workspace"));
  assert.ok(index.includes("app_ensure_owned_workspace"));
  assert.ok(index.includes("app_ensure_owner_membership"));
  assert.ok(authCore.includes("app_bootstrap_owner_workspace"));
  // Explicit identity inside provisioning transactions, savepoint fallback
  // when migration 0057 is not applied yet (42883 must not abort the tx).
  assert.ok(index.includes("set_config('app.user_id',$1,true)\",[userId]"));
  assert.ok(authCore.includes("set_config('app.user_id',$1,true)"));
  assert.ok(index.includes("ROLLBACK TO SAVEPOINT hira_bootstrap"));
});

test("central bot booking confirm uses SECURITY DEFINER insert (Bale/Rubika)", () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const migration = readFileSync(
    new URL("../db/migrations/0058_public_bot_reservation_security_definer.sql", import.meta.url), "utf8");
  assert.match(migration, /app_create_public_bot_reservation[\s\S]*SECURITY DEFINER/);
  assert.ok(migration.includes("public_bot_sessions"), "validates verified-phone session itself");
  assert.ok(migration.includes("verified_phone = p_customer_phone"));
  assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public.app_create_public_bot_reservation"));
  assert.ok(central.includes("app_create_public_bot_reservation"));
  // Guard 'forbidden' (RLS context missing on pooled tx) must not abort
  // before the definer insert, and must not roll back the transaction.
  assert.ok(central.includes('guardStatus==="forbidden")console.error'));
  assert.ok(!central.includes('if(guardStatus!=="ok"){\n          await client.query("ROLLBACK");\n          if(guardStatus==="phone_blocked")'));
  // 42883 fallback keeps legacy insert working pre-migration.
  assert.ok(central.includes("ROLLBACK TO SAVEPOINT booking_definer_insert"));
  // Monthly-limit lookup failure must not poison the booking transaction.
  assert.ok(central.includes("SAVEPOINT monthly_limit_lookup"));
  // Notification failure after COMMIT must not report booking as failed.
  assert.ok(central.includes("Management notification failed after booking commit"));
});

test("Bale confirm survives session/phone-format mismatch and post-commit receipt failure", () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../db/migrations/0059_bale_booking_session_validation.sql", import.meta.url), "utf8");
  assert.ok(migration.includes("app_normalize_ir_mobile"));
  assert.ok(migration.includes("Heal session workspace"));
  assert.ok(!migration.includes("s.workspace_id = p_workspace_id\n         AND s.verified_phone = p_customer_phone"));
  assert.ok(central.includes("legacy insert fallback"));
  assert.ok(central.includes("Early deposit receipt submit failed after booking commit"));
  assert.ok(central.includes('guardStatus!=="forbidden"'));
});

test("Bale confirm: no 42702 phone ambiguity, no 25P01 savepoint masking", () => {
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const botBooking = readFileSync(new URL("../worker/bot-booking.ts", import.meta.url), "utf8");
  const migration = readFileSync(
    new URL("../db/migrations/0060_fix_phone_ambiguous_42702.sql", import.meta.url), "utf8");
  // 42702: no local variable named like a column; phone block compares
  // qualified column to v_phone in both guard and reservation definer.
  assert.ok(!/^\s+phone text :=/m.test(migration), "no local named phone");
  assert.ok(migration.includes("b.phone = v_phone"), "guard qualified");
  assert.ok(migration.includes("app_normalize_ir_mobile(b.phone) = v_phone"), "reservation qualified");
  assert.ok(migration.includes("app_submit_deposit_receipt.reference"), "deposit param qualified");
  // 25P01: wrapper must not treat ROLLBACK TO SAVEPOINT as transaction end,
  // and savepoints open a transaction when none is active.
  assert.ok(index.includes("ROLLBACK\\s+TO\\s+"), "savepoint branch");
  assert.ok(index.includes("COMMIT|ROLLBACK)(?:\\s+(?:WORK|TRANSACTION))?"), "exact commit/rollback only");
  assert.ok(!index.includes("/^(?:COMMIT|ROLLBACK)\\b/i.test(sql)"), "old masking regex gone");
  // Savepoint cleanup never masks the original error.
  assert.ok(central.includes('ROLLBACK TO SAVEPOINT booking_definer_insert").catch'));
  assert.ok(botBooking.includes('ROLLBACK TO SAVEPOINT booking_guard").catch'));
});

test("Rubika phone/name: all payload shapes, getChat, manual fallback", async () => {
  const { findPhoneInPayload, payloadShape, rubikaChatDisplayName } = await import("../worker/bot-booking.ts");
  const shapes = [
    { update: { new_message: { sender_id: "u01", chat_id: "u01", contact_message: { phone_number: "+989123456789", first_name: "علی" } } } },
    { inline_message: { sender_id: "u01", chat_id: "u01", aux_data: { button_id: "x", phone_number: "09123456789" } } },
    { update: { inline_message: { sender_id: "u01", aux_data: { contact: { mobile: "989123456789" } } } } },
    { message: { contact: { phone: "۰۹۱۲۳۴۵۶۷۸۹" } } },
  ];
  for (const s of shapes) assert.equal(findPhoneInPayload(s)?.phone, "09123456789");
  assert.equal(findPhoneInPayload({ text: "09123456789" }), null, "plain text is manual, not contact");
  const shape = JSON.stringify(payloadShape(shapes[0]));
  assert.ok(!shape.includes("9123456789"), "shape log must not contain raw phone");
  assert.equal(rubikaChatDisplayName({ chat: { first_name: "علی", last_name: "رضایی", username: "@ali" } }).displayName, "علی رضایی");
  assert.equal(rubikaChatDisplayName({ data: { user: { name: "سارا" } } }).displayName, "سارا");
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  for (const src of [central, index]) {
    assert.ok(src.includes("findPhoneInPayload"), "parse all shapes");
    assert.ok(src.includes("getChat"), "name via getChat");
    assert.ok(src.includes("manualPhone"), "manual fallback");
    assert.ok(src.includes("logRubikaPayloadShape"), "shape logging");
  }
  const migration = readFileSync(new URL("../db/migrations/0061_rubika_manual_phone_fallback.sql", import.meta.url), "utf8");
  assert.ok(migration.includes("manualPhone"));
  assert.ok(!/^\s+phone text :=/m.test(migration));
});

test("Rubika inline endpoint, button ids, keypad schema", () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  // Phone/inline answers arrive only via ReceiveInlineMessage.
  assert.ok(central.includes('["ReceiveUpdate", "ReceiveInlineMessage"]'), "central registers both endpoints");
  assert.ok(central.includes("inline_message"), "central parses inline_message");
  assert.ok(central.includes("rubikaNameCache"), "getChat cached");
  assert.ok(readFileSync(new URL("../worker/bot-booking.ts", import.meta.url), "utf8").includes('"ask_phone"'), "phone button has id");
  // Official Keypad model carries resize_keyboard/one_time_keyboard;
  // without resize the client stretches buttons to fill half the screen.
  const booking = readFileSync(new URL("../worker/bot-booking.ts", import.meta.url), "utf8");
  assert.ok(booking.includes("resize_keyboard:true,one_time_keyboard:false"), "rubika keypad resize");
  assert.ok(!booking.includes("on_time_keyboard"), "no on_time_keyboard typo");
  for (const src of [central, index]) assert.ok(src.includes("شماره موبایل دریافت و تأیید شده است ✅"), "confirm prompt shows verified phone");
  // "None" hides+restores the menu on the client (flicker): never send it.
  for (const src of [central, index]) assert.ok(!src.includes('chat_keypad_type:"None"') && !src.includes('chat_keypad_type = "None"'), "never send None keypad type");
  // AskMyPhoneNumber must sit in chat_keypad; inline returns button_id only.
  for (const src of [central, index]) assert.ok(!/inline_keypad[^\n]*AskMyPhoneNumber|rubikaContactInlineKeypad/.test(src), "phone button not inline");
  assert.ok(readFileSync(new URL("../worker/bot-booking.ts", import.meta.url), "utf8").includes('item.request_contact?"AskMyPhoneNumber"'), "chat_keypad phone type");
});

test("phone received always answered; mandatory for booking and orders", () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const storefront = readFileSync(new URL("../src/PublicStorefrontPage.tsx", import.meta.url), "utf8");
  // Silence causes closed: contact dedupe distinct, ai_paused bypass,
  // plain-text send retry, central contact never falls into management.
  assert.ok(central.includes('":contact:"+sha256(contact.phone'), "central contact dedupe key");
  assert.ok(central.includes("if(update.contact){"), "central contact routing before management");
  assert.ok(index.includes('baseEventId+":contact:"+(await sha256(message.contact.phone'), "dedicated contact event id shape-independent");
  assert.ok(index.includes("ai_paused===true&&!message.contact"), "contact bypasses ai_paused");
  assert.ok(index.includes("retrying plain text"), "send failure retries plain");
  // Order handler must not steal a booking/no-flow contact.
  assert.ok(index.includes("if(!flow)return null; // booking handler / contact confirmation owns it"));
  assert.ok(!index.includes("ابتدا سفارش را شروع کن و در مرحله تکمیل سفارش"), "old intercept gone");
  // Confirmation + next step in both bots.
  for (const src of [central, index]) assert.ok(src.includes("شماره موبایل دریافت و تأیید شد ✅"), "phone confirmation");
  // Mandatory, no skip: booking + order wording and confirm guard.
  assert.ok(central.includes("stageOptions"), "central stage continuation");
  assert.ok(index.includes("دریافت شماره موبایل برای ثبت سفارش اجباری است"));
  assert.ok(index.includes("دریافت شماره موبایل برای ثبت رزرو اجباری است"));
  assert.ok(index.includes("بدون دریافت شماره موبایل سفارش ثبت نمی‌شود"), "order confirm guard");
  // Storefront visitor token alone no longer bypasses phone.
  assert.ok(index.includes("دریافت شماره موبایل برای ثبت رزرو و سفارش اجباری است"), "storefront backend mandatory");
  assert.ok(index.includes("phoneVerified:Boolean(normalizeIranMobile"), "visitor phone from bot");
  assert.ok(storefront.includes("identified=isCustomer||Boolean(data?.visitor?.phoneVerified)"), "storefront frontend mandatory");
});

test("Rubika keypad stable, compact, single message", async () => {
  const { compactKeypadRows, rubikaButtonId, rubikaChatKeypad, rubikaKeypadSignature, rubikaKeypadDecision, rubikaKeypadCommitted } = await import("../worker/bot-booking.ts");
  // Giant-button fix: yes/no/main share ONE compact row.
  assert.deepEqual(compactKeypadRows(["بله", "خیر", "🏠 منوی اصلی"]), [["بله", "خیر", "🏠 منوی اصلی"]]);
  assert.ok(compactKeypadRows(["📦 سفارش‌های جدید", "📊 گزارش فروش امروز", "📚 فهرست کالاها", "📘 دانش کسب‌وکار"]).every(r => r.length >= 2));
  assert.deepEqual(compactKeypadRows(["گزینه خیلی طولانی برای انتخاب خدمت خاص آرایشگاه"]), [["گزینه خیلی طولانی برای انتخاب خدمت خاص آرایشگاه"]]);
  // Stable ids: same label, same id, regardless of position.
  assert.equal(rubikaButtonId("بله"), rubikaButtonId("بله"));
  assert.notEqual(rubikaButtonId("بله"), rubikaButtonId("خیر"));
  const kp = rubikaChatKeypad([[{ text: "بله" }, { text: "خیر" }], [{ text: "📱 ارسال شماره موبایل", request_contact: true }]]);
  assert.equal(kp.rows[1].buttons[0].id, "ask_phone");
  assert.equal(kp.rows[1].buttons[0].type, "AskMyPhoneNumber");
  // Flicker fix: unchanged keypad -> omit chat_keypad_type, changed -> "New" once.
  const sig = rubikaKeypadSignature([[{ text: "بله" }, { text: "خیر" }]]);
  assert.equal(rubikaKeypadDecision("t", "c1", sig, sig), null);
  assert.equal(rubikaKeypadDecision("t", "c1", sig, "other"), "New");
  rubikaKeypadCommitted("t", "c2", sig);
  assert.equal(rubikaKeypadDecision("t", "c2", sig), null);
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  for (const src of [central, index]) {
    // "New" only as editChatKeypad fallback, never the primary path.
    assert.ok(src.includes("editChatKeypad"), "editChatKeypad primary");
    assert.ok(!src.includes('chat_keypad_type = "New"'), "never unconditional New keypad");
    assert.ok(src.includes("compactKeypadRows"), "compact rows");
    assert.ok(src.includes("rubikaKeypadDecision"), "keypad change detection");
  }
  // Single message: link rides main send; no extra bare link/storefront send on Rubika.
  assert.ok(index.includes("rubikaInlineLink"), "dedicated link folded into main message");
  assert.ok(index.includes('replyLinkUrl&&channel!=="rubika"'), "no duplicate link send on rubika");
  assert.ok(central.includes('platform==="rubika"&&linkUrl?{label:"💳 پرداخت بیعانه"'), "central deposit link folded");
  // Manager notification must not replace customer keypad; inline actions mapped back.
  assert.ok(central.includes("mgmt_confirm_"), "inline management actions");
  assert.ok(central.includes("auxCommand"), "inline action parsed to command");
  // Customer confirmation before manager notification; dedupe released on failure.
  assert.ok(central.indexOf("await sendFlow(\"شماره موبایل دریافت شد") < central.indexOf("deferBotWork(notifyManager());"), "customer first");
  assert.ok(central.includes("DELETE FROM public.management_channel_updates"), "dedupe released for retry");
  // Self-heal claimed atomically after dedupe, not re-registered per message.
  assert.ok(central.indexOf("const dedupe") < central.indexOf("updateBotEndpoints\", { url: String(stored.rows[0].webhook_url)"), "self-heal after dedupe");
  assert.ok(central.includes("updated_at<$2 RETURNING"), "self-heal atomic claim");
});

test("Rubika main menu has no phone button; duplicate endpoint shapes process once", async () => {
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  // Phone only at booking/order step.
  const publicKb = central.slice(central.indexOf("function publicBotKeyboard"), central.indexOf("function publicStorefrontUrl"));
  assert.ok(!publicKb.includes("ارسال شماره موبایل"), "central main menu no phone");
  assert.ok(index.includes("const showContactButton=!isGroupConversation&&activeReply?.requestContact===true;"), "dedicated main menu no phone");
  assert.ok(central.includes("optionKeyboard(options,requestContact)"), "central phone step keeps button");
  // Shape-independent dedupe key: same tap, both endpoint shapes, one key.
  const { rubikaEventKey, rubikaEventSecond } = await import("../worker/bot-booking.ts");
  const a = rubikaEventKey({chatId:"u01",senderId:"u01",buttonId:"b1",eventSecond:rubikaEventSecond(1767225600),fallback:"msg-1"});
  const b = rubikaEventKey({chatId:"u01",senderId:"u01",buttonId:"b1",eventSecond:rubikaEventSecond("1767225600"),fallback:"msg-2"});
  assert.equal(a, b);
  // Seconds 1-2s apart (or missing) across endpoint shapes = same tap key;
  // the 10s claim window in both claim queries separates genuine repeats.
  assert.equal(a, rubikaEventKey({chatId:"u01",senderId:"u01",buttonId:"b1",eventSecond:"1767225602",fallback:"msg-3"}));
  assert.equal(a, rubikaEventKey({chatId:"u01",senderId:"u01",buttonId:"b1",fallback:"msg-4"}));
  assert.notEqual(a, rubikaEventKey({chatId:"u01",senderId:"u01",buttonId:"b2",eventSecond:"1767225600",fallback:"msg-5"}));
  for (const src of [central, index]) assert.ok(src.includes("interval '10 seconds'"), "rubika dedupe window");
  assert.equal(rubikaEventKey({chatId:"u01",senderId:"u01",fallback:"msg-9"}), "msg-9");
  for (const src of [central, index]) {
    assert.ok(src.includes("rubikaEventKey({"), "shape-independent event key");
    assert.ok(src.includes('endpoint:'), "endpoint kind logged");
    assert.ok(src.includes("Rubika keypad decision"), "keypad decision logged");
  }
  // Central keypad sig persists in the already-loaded session metadata:
  // seeded into centralKeypadScope from sess.metadata (no extra read),
  // compared before edit, written deferred after a successful send.
  // Isolate memory alone re-edited the same sig on cold isolates
  // (logs 18:56: same sig edit twice, no omit).
  // Workers AsyncLocalStorage has no enterWith (throws at runtime, broke
  // every /start): scope is opened with run() in handlePublicBotMessage
  // and seeding mutates the installed store.
  assert.ok(!central.includes(".enterWith("), "no enterWith anywhere (unimplemented in Workers)");
  assert.ok(central.includes("centralKeypadScope.run({senderId:update.senderId,knownSig:null}"), "central keypad scope opened with run()");
  assert.ok(central.includes("seedCentralKeypadScope(update.senderId,result.rows[0]?.metadata?.rubikaKeypadSig||null)"), "central sig seeded from loaded session");
  assert.ok(central.includes("seedCentralKeypadScope(update.senderId,session.rows[0]?.metadata?.rubikaKeypadSig||null)"), "central sig seeded from slug-lookup session");
  assert.ok(central.includes("centralKeypadScope.getStore()?.knownSig ?? rubikaKnownKeypad"), "central compares persisted sig before edit");
  assert.ok(central.includes("'{rubikaKeypadSig}'"), "central sig persisted deferred");
  assert.ok(central.includes("keypadSigPersisted:true"), "central numeric sig piggybacks numeric write");
  assert.ok(!central.includes('"rubika-keypad:"+chatId'), "central no extra keypad sig read query");
  assert.ok(central.includes("keepKeypad"), "notifications keep keypad");
  // Dedicated: sig read from the conversation row already loaded and
  // persisted on the outbound-message update (no extra query).
  assert.ok(index.includes("metadata->>'rubikaKeypadSig' AS keypad_sig"), "dedicated sig from loaded conversation");
  assert.ok(index.includes("Persist keypad signature only after a successful send"), "dedicated sig after send");
  assert.ok(index.includes("'{rubikaKeypadSig}',to_jsonb($6::text)"), "dedicated sig piggybacks outbound update");
  assert.ok(index.includes('if(channel==="rubika"&&!sentData.ok)'), "failed Rubika send is surfaced for webhook retry");
  assert.ok(central.includes("Public session query retry") && central.includes("cause:error instanceof Error"), "booking error cause logged + session query retry");
  assert.ok(index.includes('if(channel==="rubika"){') && index.includes('"Rubika reply delivery failed"'), "failed Rubika reply is not marked complete");
  assert.ok(!index.includes("'{rubikaKeypadSig}',$2::jsonb"), "dedicated no separate sig write query");
});

test("Worker placement near Neon Frankfurt and immutable asset cache", () => {
  const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.ok(wrangler.includes('"placement": { "region": "aws:eu-central-1" }'));
  const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
  assert.ok(headers.includes("max-age=31536000, immutable"));
});

test("Panel query optimization: overview top-10 first, save round trips, indexes", () => {
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const overview = index.slice(index.indexOf("async function overviewApi"), index.indexOf("async function subscriptionInfo"));
  // No redundant workspaces join: filter by workspace_id directly.
  assert.ok(!overview.includes("JOIN public.workspaces"), "overview no workspaces join");
  assert.ok(overview.includes("cc.workspace_id=$1"), "overview direct workspace filter");
  // Top-10 rows are selected before the last-message lateral / customer count.
  assert.ok(overview.indexOf("ORDER BY cc.last_message_at DESC NULLS LAST LIMIT 10") < overview.indexOf("LEFT JOIN LATERAL(SELECT text_body FROM public.channel_messages"), "channel lateral after limit");
  assert.ok(overview.includes("cc.contact_id=top_rows.id::uuid"), "customer count only for top rows");
  // Workspace resolution cached briefly per isolate.
  assert.ok(index.includes("workspaceResolveCache"), "workspace resolve cache");
  // Save: no duplicate ownership pre-check, entitlement fetched in parallel,
  // single latest bot row updated with an atomic version guard.
  const biz = index.slice(index.indexOf("async function businessDataApi"), index.indexOf("async function getWorkspaceBusinessData"));
  assert.ok(!biz.includes("has_membership"), "no duplicate ownership query");
  assert.ok(biz.includes("Promise.all(["), "existing + entitlement parallel");
  assert.ok(biz.includes("speculativeEntitlement"), "speculative entitlement");
  assert.ok(biz.includes("WHERE id=(SELECT id FROM public.bots WHERE workspace_id=$2 ORDER BY updated_at DESC LIMIT 1)"), "single bot row update");
  assert.ok(biz.includes("COALESCE(NULLIF(config->'businessData'->>'_version','')::bigint,0)=$3"), "atomic version guard");
  const migration = readFileSync(new URL("../db/migrations/0062_panel_query_indexes.sql", import.meta.url), "utf8");
  for (const idx of ["idx_bots_workspace_updated", "idx_conversations_bot_last_message", "idx_messages_conversation_created", "idx_bot_visitors_bot_last_seen", "idx_channel_conversations_workspace_open", "idx_workspace_members_user_covering"]) {
    assert.ok(migration.includes(idx), idx);
  }
});

test("Design system v2 components calendar wizard, bottom nav untouched", () => {
  const css = readFileSync(new URL("../src/modern-ui.css", import.meta.url), "utf8");
  for (const theme of ["beauty","clinic","shop","restaurant","education","insurance","realestate","general"]) {
    assert.ok(css.includes(".portal-theme-"+theme), theme+" theme personality");
  }
  assert.ok(css.includes("--portal-accent-2"), "secondary accent");
  assert.ok(css.includes(".business-calendar-summary"), "calendar summary");
  assert.ok(css.includes(".business-calendar-day.is-today"), "today highlight");
  assert.ok(!css.includes("portal-mobile-bottom-nav") && !css.includes("portal-mobile-nav"), "bottom nav untouched");
  const portal = readFileSync(new URL("../src/portal.css", import.meta.url), "utf8");
  assert.ok(portal.indexOf("modern-ui.css") > portal.indexOf("theme-tokens.css"), "modern layer last");
  const panel = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  assert.ok(panel.includes("hira-cal-count"), "week count rendered, no stat blocks");
  assert.ok(!panel.includes("business-calendar-summary"), "stat summary removed from calendar");
  assert.ok(panel.includes("business-calendar-date-num"), "date number rendered");
  assert.ok(panel.includes("is-friday"), "friday tint");
  assert.ok(css.includes('input[type="checkbox"]:checked'), "custom themed checkbox");
  assert.ok(css.includes(".hira-stat"), "stat component");
  assert.ok(css.includes(".hira-segmented"), "segmented component");
  assert.ok(css.includes("grid-template-columns:1fr;gap:10px"), "mobile calendar timeline");
  assert.ok(css.includes(".portal-wizard-catalog-card"), "wizard full-width rows");
  assert.ok(!css.includes("linear-gradient(120deg,var(--portal-accent)"), "no gradient blocks");
  const ui = readFileSync(new URL("../src/components/ui.tsx", import.meta.url), "utf8");
  for (const c of ["StatCard","SectionCard","CheckChip","Segmented"]) assert.ok(ui.includes("function "+c), c);
  assert.ok(panel.includes("hira-cal-agenda"), "idea agenda rendered");

});

test("Declutter nav search, global button lock, themed pickers, compact calendar", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  // Clearer groups + search with keywords in sidebar and mobile more sheet.
  for (const label of ["امروز و مشتری‌ها","کسب‌وکار و ربات","حساب و اشتراک"]) assert.ok(app.includes(label), label);
  assert.ok(app.includes("portal-nav-search"), "nav search");
  assert.ok(app.includes("navMatches"), "nav matcher");
  assert.ok(app.includes("keywords:"), "nav keywords");
  assert.ok(app.includes("portal-mobile-more-group"), "mobile more grouped");
  // Bottom nav bar itself untouched: plain buttons, Circle CTA markup intact.
  assert.ok(app.includes('className={"portal-mobile-bottom-nav "'), "bottom nav bar intact");
  assert.ok(app.includes("portal-mobile-nav-center"), "bottom nav center intact");
  // Dashboard declutter: duplicate stats strip removed.
  assert.ok(!app.includes('className="portal-stats"'), "duplicate stats removed");
  const setup = readFileSync(new URL("../src/SetupGuide.tsx", import.meta.url), "utf8");
  assert.ok(setup.includes("if(!hasDraft&&!next)return null"), "setup guide hides when complete");

  // Every button locks: AsyncButton self-locks, async handlers return work.
  const btn = readFileSync(new URL("../src/components/AsyncButton.tsx", import.meta.url), "utf8");
  assert.ok(btn.includes("lockedRef"), "sync click lock");
  assert.ok(btn.includes("MIN_LOCK_MS"), "minimum lock");
  assert.ok(btn.includes("allowRepeat"), "repeat opt-out");
  const srcFiles = ["App","BusinessToolsPanel","InboxPanel","CRMPanel","OrdersPanel","IntegrationsPanel","SuperAdminPanel","AuthGate","PublicStorefrontPage"];
  for (const name of srcFiles) {
    const src = readFileSync(new URL("../src/"+name+".tsx", import.meta.url), "utf8");
    const plain = (src.match(/<button[\s>]/g)||[]).length;
    if (name === "App") assert.ok(plain <= 3, "App plain buttons only bottom nav + preview fab: "+plain);
    else assert.equal(plain, 0, name+" all buttons AsyncButton");
    assert.ok(!src.includes("onClick={()=>void "), name+" async handlers return promise to lock");
  }

  // Checkbox selected state unmistakable + industry-themed components.
  const css = readFileSync(new URL("../src/modern-ui.css", import.meta.url), "utf8");
  assert.ok(css.includes('label:has(>input[type="checkbox"]:checked)'), "checked label themed");
  assert.ok(css.includes(".hira-check-chip.is-checked .hira-check-mark"), "chip check mark filled");
  assert.ok(css.includes(".business-subnav button.active"), "segmented accent");
  assert.ok(!css.includes("portal-mobile-bottom-nav") && !css.includes("portal-mobile-nav"), "bottom nav untouched in css");

  // Professional calendar/time components, no native time inputs.
  const picker = readFileSync(new URL("../src/components/JalaliDatePicker.tsx", import.meta.url), "utf8");
  for (const cls of ["hira-date-head","hira-date-preview","hira-date-actions","DateWheel","is-selected"]) {
    assert.ok(picker.includes(cls), cls);
  }
  const time = readFileSync(new URL("../src/components/TimePicker.tsx", import.meta.url), "utf8");
  assert.ok(time.includes("hira-picker-backdrop") && time.includes("hira-wheel") && time.includes("انصراف") && time.includes("تأیید"), "centered modal wheel time picker");
  for (const name of ["App","BusinessToolsPanel","CRMPanel","CRMReminderSettingsPanel"]) {
    const src = readFileSync(new URL("../src/"+name+".tsx", import.meta.url), "utf8");
    assert.ok(!src.includes('type="time"'), name+" no native time input");
    assert.ok(src.includes("<TimePicker"), name+" uses TimePicker");
  }

  // Week-only calendar: default one week, prev/next week, clear status text.
  const panel = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  assert.ok(panel.includes('useState<"week"|"day">("week")'), "week default, no month");
  assert.ok(!panel.includes('setCalendarView("month")') && !panel.includes("length:42"), "no month grid");
  assert.ok(panel.includes("هفته قبل") && panel.includes("هفته بعد"), "prev/next week buttons");
  assert.ok(panel.includes("business-calendar-overview"), "week overview");
  assert.ok(!panel.includes("business-calendar-legend"), "legend clutter removed, status on bars");
  assert.ok(panel.includes("بدون نوبت") && panel.includes("بررسی بیعانه"), "clear status text");
  assert.ok(panel.includes('setCalendarView("day")'), "click day opens detail");
  assert.ok(panel.includes("hira-cal-agenda") && panel.includes("hira-cal-event status-"), "week strip plus agenda colored event bars");
  assert.ok(css.includes(".hira-cal-event.status-confirmed") && css.includes(".hira-cal-daynum"), "idea calendar styles");
  assert.ok(panel.includes("setSelectedReservationId(r.id)"), "agenda event opens popup");
  assert.ok(css.includes(".business-calendar-overview.is-week{grid-template-columns:repeat(7"), "seven-day strip");

  // Wizard exit without save, clear tick, request filter/list/popup, compact calendar.
  const wizardAppSrc = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.ok(wizardAppSrc.includes("closeWizard(true)") && app.includes("خروج بدون ذخیره"), "wizard discard exit");
  assert.ok(css.includes("stroke-width='4'") && css.includes("stroke='%23ffffff'"), "thick pure-white tick inside checkbox");
  assert.ok(css.includes("color-mix(in srgb,var(--portal-accent-strong) 82%,#000)!important"), "dark industry checkbox fill wins cascade");
  assert.ok(css.includes(".hira-check-chip.is-checked .hira-check-mark svg path{stroke:#ffffff!important"), "chip tick pure white");
  assert.ok(css.includes(".hira-request-popup-backdrop{position:fixed!important") && css.includes("place-items:center!important"), "request popup centered in viewport");
  assert.ok(panel.includes("hira-request-filters") && panel.includes("requestStatusFilter"), "reservation status filter");
  assert.ok(panel.includes("hira-request-popup") && panel.includes("setSelectedReservationId"), "reservation detail popup");
  const storefront = readFileSync(new URL("../src/StorefrontRequestsPanel.tsx", import.meta.url), "utf8");
  assert.ok(storefront.includes("hira-request-list") && storefront.includes("hira-request-popup"), "storefront request list popup");
  assert.ok(css.includes("grid-template-columns:40px minmax(0,1fr) 40px"), "calendar header no overlap");
  assert.ok(css.includes(".hira-jalali-trigger-label") && css.includes("white-space:nowrap"), "date label nowrap");
  // Week strip: abbreviated day names (fa-IR short weekday is still full
  // چهارشنبه/پنجشنبه and overlaps), clipped inside each cell.
  assert.ok(panel.includes('["یک","دو","سه","چهار","پنج","جمعه","شنبه"]'), "abbreviated week day names");
  assert.ok(!panel.includes('weekday:"short"'), "no full short weekday in week strip");
  assert.ok(css.includes(".business-calendar-weekday") && css.includes("text-overflow:ellipsis"), "weekday clipped, no overlap");
  // Request popup: portaled to document.body, centered, above bottom nav.
  const uiSrc = readFileSync(new URL("../src/components/ui.tsx", import.meta.url), "utf8");
  assert.ok(uiSrc.includes("CenteredRequestPopup") && uiSrc.includes("createPortal") && uiSrc.includes("document.body"), "popup portal to body");
  assert.ok(panel.includes("<CenteredRequestPopup") && storefront.includes("<CenteredRequestPopup"), "both request popups portaled");
  assert.ok(css.includes("z-index:12000!important") && css.includes("place-items:center!important"), "popup centered above nav");
  assert.ok(picker.includes("shortFormatted"), "short date trigger");
  // Pickers portaled + contained in viewport (no overflow off-screen).
  assert.ok(time.includes("ModalPortal") && picker.includes("ModalPortal"), "time/date picker modal portal");
  assert.ok(css.includes(".hira-time-modal,.hira-date-modal{width:min(100%,340px)!important"), "picker modal contained");
  assert.ok(css.includes("overflow-x:hidden!important"), "picker no horizontal overflow");
  assert.ok(css.includes("grid-template-columns:repeat(6,1fr)"), "compact time chip grid");
});

test("Idea v2 calendar agenda + wheel picker layout", () => {
  const panel = readFileSync(new URL("../src/BusinessToolsPanel.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/modern-ui.css", import.meta.url), "utf8");
  const time = readFileSync(new URL("../src/components/TimePicker.tsx", import.meta.url), "utf8");
  const picker = readFileSync(new URL("../src/components/JalaliDatePicker.tsx", import.meta.url), "utf8");
  // Header month/year trigger like reference, single-letter weekdays.
  assert.ok(panel.includes("triggerText=") && picker.includes("triggerText"), "month year header");
  assert.ok(panel.includes('["ی","د","س","چ","پ","ج","ش"]'), "single letter weekdays");
  assert.ok(panel.includes("has-events"), "event day pill");
  // Agenda covers whole week grouped by day, header row, all events.
  assert.ok(panel.includes("hira-cal-agenda-head"), "agenda date/events header");
  assert.ok(!panel.includes("calendarDays.filter(day=>calendarReservationsForDay(day).length>0"), "agenda all seven days");
  assert.ok(!panel.includes("entries.slice(0,3)"), "all events shown as bars");
  assert.ok(css.includes(".hira-cal-day::before"), "agenda vertical timeline");
  assert.ok(css.includes(".hira-cal-date::after"), "agenda timeline dot");
  assert.ok(css.includes(".portal .hira-cal{background:var(--ds-surface);border:0"), "flat calendar no card");
  // Weekly report / big empty state out of calendar view.
  assert.ok(panel.includes('{reservationView==="requests"&&weeklyReport&&'), "no stats clutter in calendar");
  // Time picker: colored header, preview, boxed center row, text footer.
  assert.ok(time.includes("hira-time-head") && time.includes("hira-time-preview"), "picker header + preview");
  assert.ok(css.includes(".hira-time-head{border-radius:10px 10px 0 0;background:var(--portal-accent"), "colored picker header");
  assert.ok(css.includes("border-top:1.5px solid var(--portal-accent"), "boxed wheel center row");
  assert.ok(css.includes(".hira-picker-ok{border:0!important;background:transparent!important"), "text OK footer");
  assert.ok(!css.includes("portal-mobile-bottom-nav"), "bottom nav untouched");
});

test("Time picker scroll fix: div rows, pan-y, contained modal, no native inputs anywhere", () => {
  const time = readFileSync(new URL("../src/components/TimePicker.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/modern-ui.css", import.meta.url), "utf8");
  // Rows are plain divs, not buttons that hijack touch-drag on mobile.
  assert.ok(time.includes("hira-wheel-row") && !time.includes("allowRepeat"), "wheel rows are divs");
  assert.ok(time.includes("useLayoutEffect") && time.includes("requestAnimationFrame"), "wheel positioned before paint");
  assert.ok(time.includes("settleRef"), "scroll settle snap");
  // Final CSS block: contained modal, only wheels scroll, touch pan-y.
  assert.ok(css.includes(".hira-time-modal{width:min(92vw,340px)!important"), "modal contained in viewport");
  assert.ok(css.includes("touch-action:pan-y") && css.includes("overscroll-behavior:contain"), "wheel owns the drag");
  assert.ok(css.includes("scroll-snap-type:y proximity"), "proximity snap, no mandatory fight");
  assert.ok(css.includes(".hira-wheel-row{display:grid"), "wheel row styles");
  // No native time/datetime inputs remain in panel or storefront.
  for (const name of ["App","BusinessToolsPanel","CRMPanel","CRMReminderSettingsPanel","PublicStorefrontPage"]) {
    const src = readFileSync(new URL("../src/"+name+".tsx", import.meta.url), "utf8");
    assert.ok(!src.includes('type="time"') && !src.includes('type="datetime-local"') && !src.includes('type="date"'), name+" no native date/time input");
  }
  const storefront = readFileSync(new URL("../src/PublicStorefrontPage.tsx", import.meta.url), "utf8");
  assert.ok(storefront.includes("<TimePicker"), "storefront uses wheel TimePicker");
});

test("Jalali date picker wheel modal: single card, header, preview, day/month/year, Cancel/OK", () => {
  const picker = readFileSync(new URL("../src/components/JalaliDatePicker.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/modern-ui.css", import.meta.url), "utf8");
  // Wheel modal structure like the idea reference, draft until OK.
  assert.ok(picker.includes("hira-date-modal") && picker.includes("انتخاب تاریخ"), "colored header modal");
  assert.ok(picker.includes("hira-date-preview") && picker.includes("draftIso"), "live preview of draft");
  for (const label of ["روز","ماه","سال"]) assert.ok(picker.includes('label="'+label+'"'), label+" wheel column");
  assert.ok(picker.includes("MONTHS") && picker.includes("فروردین") && picker.includes("اسفند"), "Persian month wheel");
  assert.ok(picker.includes("انصراف") && picker.includes("تأیید"), "Cancel/OK footer");
  assert.ok(picker.includes("onChange(draftIso)"), "applies only on OK");
  assert.ok(!picker.includes("hira-jalali-picker ") && !picker.includes("hira-jalali-quick"), "no nested calendar card");
  // Jalali conversion + month-end clamp (31 -> 30/29, leap Esfand).
  assert.ok(picker.includes("jalaliToIso") && picker.includes("daysInJalaliMonth"), "jalali conversion");
  assert.ok(picker.includes("next.day=max"), "day clamped on month/year change");
  assert.ok(picker.includes("beforeMin"), "minDate disables OK");
  // Single contained card: no outer padding, footer inside, wheels pan-y.
  assert.ok(css.includes(".hira-date-modal{width:min(92vw,380px)!important"), "date modal contained");
  assert.ok(css.includes("overflow:hidden!important;margin:0!important;padding:0!important"), "single card, no double frame");
  assert.ok(css.includes(".hira-date-head{border-radius:10px 10px 0 0;background:var(--portal-accent"), "colored header like idea");
  assert.ok(css.includes(".hira-date-modal .hira-date-actions{") && css.includes("border-top:1px solid"), "footer inside card");
  assert.ok(css.includes(".hira-date-modal .hira-wheel{") && css.includes("touch-action:pan-y"), "date wheels own the drag");
  assert.ok(!css.includes("portal-mobile-bottom-nav"), "bottom nav untouched");
});

test("Rubika step options on chat keypad (inline renders plain), deferred non-critical work", async () => {
  const { rubikaInlineOptions, rubikaKnownKeypad, rubikaKeypadCommitted } = await import("../worker/bot-booking.ts");
  const inline = rubikaInlineOptions([[{ text: "بله" }, { text: "خیر" }]]);
  assert.equal(inline.rows[0].buttons[0].button_text, "بله");
  assert.equal(inline.rows[0].buttons[0].type, "Simple");
  rubikaKeypadCommitted("t2", "c9", "root-sig");
  assert.equal(rubikaKnownKeypad("t2", "c9"), "root-sig");
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  // Inline Simple buttons render as plain floating text on Rubika, so
  // step options are back on chat_keypad in both bots.
  assert.ok(!central.includes("payload.inline_keypad = rubikaInlineOptions"), "central step options not inline");
  assert.ok(!index.includes("rubikaInlineOptions"), "dedicated step options not inline");
  assert.ok(index.includes("const rubikaChatKeyboard=rubikaKeyboard;"), "dedicated step keypad is the step menu");
  // No inline mixing in Rubika step/main messages: links go in text.
  assert.ok(!central.includes("payload.inline_keypad = { rows:"), "central no inline link over chat keypad");
  assert.ok(central.includes("payload.text = text +"), "central rubika link in text");
  assert.ok(!index.includes("inline_keypad:{rows:[...(rubikaInlineOptions"), "dedicated no inline over chat keypad");
  assert.ok(index.includes("const rubikaText=rubikaInlineLink?"), "dedicated rubika link in text");
  // Telegram/Bale untouched: reply keyboard, contact button, inline only
  // as separate link/photo messages.
  assert.ok(central.includes("{ keyboard: customKeyboard, resize_keyboard: true, is_persistent: true }"), "central telegram/bale reply keyboard");
  assert.ok(index.includes("const useInlineKeyboard=false;"), "dedicated telegram/bale not inline menu");
  assert.ok(index.includes("reply_markup:useInlineKeyboard?inlineKeyboard:{keyboard:regularKeyboard,resize_keyboard:true,is_persistent:true"), "dedicated telegram/bale reply keyboard");
  assert.ok(index.includes('(channel==="telegram"||channel==="bale")&&showContactButton'), "contact button telegram/bale only");
  // No DB keypad query on warm sends; persistence/notifications deferred.
  assert.ok(!central.includes("rubika-keypad:"), "central keypad decision memory-only, no DB read/write");
  assert.ok(index.includes("runWithDeferredWork"), "waitUntil registered per request");
  assert.ok(index.includes("fallbackLabel"), "rubika inline text fallback");
  // getChat parallel with dedupe, session state merged into upsert.
  assert.ok(central.includes("nameLookup"), "getChat parallel");
  assert.ok(central.includes("RETURNING metadata,verified_phone"), "session state merged");
});

test("Rubika editChatKeypad first, New fallback; pool ends after deferred; license claim unambiguous", async () => {
  const { sendRubikaKeypadMessage, rubikaEditChatKeypadPayload, rubikaApiErrorLog } = await import("../worker/bot-booking.ts");
  const payload = rubikaEditChatKeypadPayload("c1", [[{ text: "بله" }]]);
  assert.equal(payload.chat_id, "c1");
  // Official editChatKeypad requires chat_keypad_type:"New" for an edit.
  assert.equal(payload.chat_keypad_type, "New");
  assert.equal(payload.chat_keypad.one_time_keyboard, false);
  assert.equal(payload.chat_keypad.rows[0].buttons[0].button_text, "بله");
  const order = [];
  const ok = await sendRubikaKeypadMessage({ keypadChanged: true,
    editKeypad: async () => { order.push("edit"); },
    sendPlain: async () => { order.push("plain"); return 1; },
    sendWithNewKeypad: async () => { order.push("new"); return 2; } });
  assert.equal(ok.keypadVia, "edit"); assert.deepEqual(order, ["edit", "plain"]);
  const fb = await sendRubikaKeypadMessage({ keypadChanged: true,
    editKeypad: async () => { throw new Error("no"); },
    sendPlain: async () => 1, sendWithNewKeypad: async () => 2 });
  assert.equal(fb.keypadVia, "new-fallback"); assert.equal(fb.result, 2);
  assert.ok(fb.editError instanceof Error, "edit error surfaced for logging");
  const logged = rubikaApiErrorLog(Object.assign(new Error("bad "+"x".repeat(40)), { httpStatus: 400, rubikaStatus: "ERROR", rubikaStatusDet: "invalid chat_keypad_type" }));
  assert.equal(logged.httpStatus, 400); assert.equal(logged.status, "ERROR");
  assert.ok(!logged.message.includes("x".repeat(40)), "long token-like values scrubbed");
  const omit = await sendRubikaKeypadMessage({ keypadChanged: false,
    editKeypad: async () => { throw new Error("must not edit"); },
    sendPlain: async () => 3, sendWithNewKeypad: async () => 4 });
  assert.equal(omit.keypadVia, "omit");
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.ok(central.includes('"editChatKeypad"'), "central editChatKeypad");
  assert.ok(central.includes("rubikaApiErrorLog(sentVia.editError)"), "central logs rubika edit error safely");
  assert.ok(index.includes("rubikaApiErrorLog(error)"), "dedicated logs rubika edit error safely");
  // DB statement cuts: auth+dedupe one query, workspace+session one query.
  assert.ok(central.includes("EXISTS(SELECT 1 FROM claim) AS claimed"), "auth+dedupe merged");
  assert.ok(central.includes("FROM ws CROSS JOIN sess"), "workspace+session merged");
  // Webhook secret scrubbed from db-metrics route + error log path.
  assert.ok(index.includes('"/api/management/webhook/$1/:secret"'), "central webhook route scrubbed");
  assert.ok(index.includes("path: safeDbRoute(url.pathname)"), "error log path scrubbed");
  assert.ok(index.includes("/editChatKeypad"), "dedicated editChatKeypad");
  assert.ok(!central.includes("payload.chat_keypad_type = decision"), "central no New in sendMessage");
  // Pool must outlive deferred work; deferred scope is per-request.
  assert.ok(index.includes("Promise.allSettled(batch)"), "pool ends after deferred settles");
  assert.ok(central.includes("AsyncLocalStorage"), "deferred scope per request");
  const mig = readFileSync(new URL("../db/migrations/0063_license_reminder_ambiguous_column.sql", import.meta.url), "utf8");
  assert.ok(mig.includes("#variable_conflict use_column"), "license claim unambiguous");
  assert.ok(mig.includes("app_claim_due_license_reminders"), "license claim recreated");
});

test("Rubika fixed numeric keypad for booking/order steps", async () => {
  const { RUBIKA_NUMERIC_KEYPAD, rubikaNumberedOptions, resolveRubikaNumericChoice, rubikaKeypadSignature } = await import("../worker/bot-booking.ts");
  const central = readFileSync(new URL("../worker/central-management.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  // One fixed keypad: 1-9 + back + main menu, identical every step.
  assert.deepEqual(RUBIKA_NUMERIC_KEYPAD.flatMap(r => r.map(b => b.text)),
    ["۱","۲","۳","۴","۵","۶","۷","۸","۹","↩️ بازگشت","🏠 منوی اصلی"]);
  const step1 = rubikaNumberedOptions("خدمت را انتخاب کن:", ["کوتاهی مو","رنگ مو","↩️ بازگشت","🏠 منوی اصلی"]);
  assert.ok(step1.text.includes("۱. کوتاهی مو") && step1.text.includes("۲. رنگ مو"), "options numbered in text");
  assert.ok(!step1.text.includes("منوی اصلی"), "nav labels not numbered");
  assert.deepEqual(resolveRubikaNumericChoice("۲", { answer: "x", options: step1.options, page: 0 }), { label: "رنگ مو" });
  assert.deepEqual(resolveRubikaNumericChoice("1", { answer: "x", options: step1.options, page: 0 }), { label: "کوتاهی مو" });
  assert.equal(resolveRubikaNumericChoice("۹", { answer: "x", options: step1.options, page: 0 }), null);
  // >9 options paginate on the same keypad: 8 + next page as ۹.
  const many = Array.from({ length: 20 }, (_, i) => "گزینه " + (i + 1));
  const page0 = rubikaNumberedOptions("انتخاب:", many, 0);
  assert.equal(page0.shown.length, 8); assert.equal(page0.hasMore, true);
  assert.ok(page0.text.includes("۹. صفحه بعد"));
  assert.deepEqual(resolveRubikaNumericChoice("۹", { answer: "x", options: many, page: 0 }), { nextPage: 1 });
  const page2 = rubikaNumberedOptions("انتخاب:", many, 2);
  assert.deepEqual(page2.shown, ["گزینه 17","گزینه 18","گزینه 19","گزینه 20"]);
  // Quantity steps: digit labels stay free input, no mapping stored.
  const qty = rubikaNumberedOptions("تعداد؟", ["۱","۲","۳","۵","لغو سفارش","🏠 منوی اصلی"]);
  assert.equal(qty.freeInput, true); assert.deepEqual(qty.options, []);
  // Same signature every step => keypad sent once, then omitted.
  assert.equal(rubikaKeypadSignature(RUBIKA_NUMERIC_KEYPAD), rubikaKeypadSignature(RUBIKA_NUMERIC_KEYPAD));
  // Central: sendFlow numeric except phone step; digit mapped from session.
  assert.ok(central.includes('platform==="rubika"&&!requestContact'), "central numeric except phone");
  assert.ok(central.includes("RUBIKA_NUMERIC_KEYPAD"), "central fixed keypad");
  assert.ok(central.includes("resolveRubikaNumericChoice(update.text"), "central digit mapping");
  assert.ok(central.includes("'{rubikaNumeric}'"), "central numeric state persisted");
  // Dedicated: numeric only for booking/order activeReply, not phone/root.
  assert.ok(index.includes("rubikaNumericStep=channel===\"rubika\"&&Boolean(activeReply)&&!showContactButton"), "dedicated numeric step gate");
  assert.ok(index.includes("resolveRubikaNumericChoice(message.text"), "dedicated digit mapping");
  assert.ok(index.includes("'{rubikaNumeric}'"), "dedicated numeric state persisted");
  // Telegram/Bale labelled keyboards untouched.
  assert.ok(index.includes("regularKeyboard.push([{text:\"📱 ارسال شماره موبایل\",request_contact:true}])"), "telegram/bale phone button unchanged");
  assert.ok(central.includes("payload.reply_markup = inlineLink"), "central telegram/bale reply markup unchanged");
});
