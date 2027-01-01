// Shared deposit (بیعانه) settings: workspace-level default payment config
// plus a per-service override. Used by the panel, the public storefront and
// both bots so the amount/instructions a customer sees are always identical.
//
// Service override model (catalogItems[].deposit):
//   mode: "inherit" -> use the workspace default exactly as before
//         "required" -> this service needs a deposit with its own amount
//                       (payment fields fall back to the workspace default
//                        when left empty)
//         "none"     -> never ask a deposit for this service
// Payment methods: "card" (کارت‌به‌کارت), "gateway" (درگاه/لینک پرداخت),
// "cash" (نقدی/حضوری). The gateway is config-only: a payment link the
// customer opens; no real gateway API call happens without merchant keys.

export type DepositPaymentMethod = "card" | "gateway" | "cash";
export type ServiceDepositMode = "inherit" | "required" | "none";

export interface DepositPaymentConfig {
  paymentMethod: DepositPaymentMethod;
  cardNumber: string;
  accountName: string;
  bankName: string;
  gatewayProvider: string;
  gatewayPaymentLink: string;
  gatewayMerchantId: string;
  paymentInstructions: string;
}

export interface WorkspaceDepositConfig extends DepositPaymentConfig {
  required: boolean;
  method: "fixed" | "percentage";
  amount: string;
  unit: "تومان" | "ریال";
}

export interface ServiceDepositConfig extends Omit<DepositPaymentConfig,"paymentMethod"> {
  mode: ServiceDepositMode;
  method: "fixed" | "percentage";
  amount: string;
  unit: "تومان" | "ریال";
  paymentMethod: DepositPaymentMethod | "inherit";
}

export const emptyDepositPayment = (): DepositPaymentConfig => ({
  paymentMethod: "card", cardNumber: "", accountName: "", bankName: "",
  gatewayProvider: "", gatewayPaymentLink: "", gatewayMerchantId: "",
  paymentInstructions: "",
});
export const emptyWorkspaceDeposit = (): WorkspaceDepositConfig => ({
  ...emptyDepositPayment(), required: false, method: "fixed", amount: "", unit: "تومان",
});
export const emptyServiceDeposit = (): ServiceDepositConfig => ({
  ...emptyDepositPayment(), mode: "inherit", method: "fixed", amount: "",
  unit: "تومان", paymentMethod: "inherit",
});

const text = (v: unknown, max = 1000) => typeof v === "string" ? v.trim().slice(0, max) : "";
export function depositDigits(value: unknown): string {
  return String(value ?? "")
    .replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[^0-9]/g, "");
}
// Iranian bank card: exactly 16 digits (spaces/dashes/Persian digits ok).
export function normalizeCardNumber(value: unknown): string {
  const digits = depositDigits(value);
  return digits.length === 16 ? digits : "";
}
export function formatCardNumber(value: unknown): string {
  const digits = normalizeCardNumber(value) || depositDigits(value);
  return digits.replace(/(\d{4})(?=\d)/g, "$1-");
}
export function normalizePaymentLink(value: unknown): string {
  const raw = text(value, 500);
  if (!raw) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    if (url.username || url.password) return "";
    return url.toString();
  } catch { return ""; }
}

function sanitizePayment(input: any): DepositPaymentConfig {
  const cfg = input && typeof input === "object" ? input : {};
  return {
    paymentMethod: ["card", "gateway", "cash"].includes(String(cfg.paymentMethod)) ? cfg.paymentMethod : "card",
    cardNumber: normalizeCardNumber(cfg.cardNumber) || depositDigits(cfg.cardNumber).slice(0, 19),
    accountName: text(cfg.accountName, 120),
    bankName: text(cfg.bankName, 80),
    gatewayProvider: text(cfg.gatewayProvider, 80),
    gatewayPaymentLink: normalizePaymentLink(cfg.gatewayPaymentLink),
    gatewayMerchantId: text(cfg.gatewayMerchantId, 120),
    paymentInstructions: text(cfg.paymentInstructions, 1000),
  };
}
export function sanitizeWorkspaceDeposit(input: any): WorkspaceDepositConfig {
  const cfg = input && typeof input === "object" ? input : {};
  return {
    ...sanitizePayment(cfg),
    required: cfg.required === true,
    method: cfg.method === "percentage" ? "percentage" : "fixed",
    amount: depositDigits(cfg.amount).slice(0, 20),
    unit: cfg.unit === "ریال" ? "ریال" : "تومان",
  };
}
export function sanitizeServiceDeposit(input: any): ServiceDepositConfig {
  const cfg = input && typeof input === "object" ? input : {};
  const payment = sanitizePayment(cfg);
  return {
    ...payment,
    mode: ["required", "none"].includes(String(cfg.mode)) ? cfg.mode : "inherit",
    method: cfg.method === "percentage" ? "percentage" : "fixed",
    amount: depositDigits(cfg.amount).slice(0, 20),
    unit: cfg.unit === "ریال" ? "ریال" : "تومان",
    paymentMethod: ["card", "gateway", "cash"].includes(String(cfg.paymentMethod)) ? cfg.paymentMethod : "inherit",
  };
}

// Returns a Persian error message, or "" when the config is usable.
export function validateDepositPayment(cfg: DepositPaymentConfig, strict = true): string {
  if (cfg.paymentMethod === "card") {
    if (cfg.cardNumber && !normalizeCardNumber(cfg.cardNumber)) return "شماره کارت بیعانه باید ۱۶ رقم باشد.";
    if (strict && !normalizeCardNumber(cfg.cardNumber)) return "شماره کارت بیعانه باید ۱۶ رقم باشد.";
    if (strict && !cfg.accountName.trim()) return "نام صاحب کارت برای بیعانه را وارد کن.";
  }
  if (cfg.paymentMethod === "gateway" && !normalizePaymentLink(cfg.gatewayPaymentLink))
    return "لینک پرداخت درگاه بیعانه معتبر نیست؛ لینک کامل پرداخت را وارد کن.";
  return "";
}
export function validateDepositAmount(method: string, amount: unknown): string {
  const configured = Number(depositDigits(amount));
  if (!Number.isSafeInteger(configured) || configured < 1)
    return method === "percentage" ? "درصد بیعانه باید بین ۱ تا ۱۰۰ باشد." : "مبلغ بیعانه معتبر و بزرگ‌تر از صفر وارد کن.";
  if (method === "percentage" && configured > 100) return "درصد بیعانه باید بین ۱ تا ۱۰۰ باشد.";
  return "";
}

export interface ResolvedDeposit {
  confirmationMode: string;
  required: boolean;
  amountMinor: number | null;
  error: string;
  payment: DepositPaymentConfig;
  gatewayLink: string;
}

function servicePriceMinor(service: any): number | null {
  const digits = depositDigits(service?.price);
  if (!digits) return null;
  const price = Number(digits) * (String(service?.priceUnit || "").includes("تومان") ? 10 : 1);
  return Number.isSafeInteger(price) && price > 0 ? price : null;
}

export function resolveServiceDeposit(data: any, service: any): ResolvedDeposit {
  const workspace = sanitizeWorkspaceDeposit(data?.booking?.deposit);
  const globalMode = ["manual", "phone", "deposit"].includes(String(data?.booking?.confirmationMode || ""))
    ? String(data.booking.confirmationMode) : "manual";
  const svc = sanitizeServiceDeposit(service?.deposit);
  const payment: DepositPaymentConfig = svc.mode === "required"
    ? {
        paymentMethod: svc.paymentMethod === "inherit" ? workspace.paymentMethod : svc.paymentMethod,
        cardNumber: svc.cardNumber || workspace.cardNumber,
        accountName: svc.accountName || workspace.accountName,
        bankName: svc.bankName || workspace.bankName,
        gatewayProvider: svc.gatewayProvider || workspace.gatewayProvider,
        gatewayPaymentLink: svc.gatewayPaymentLink || workspace.gatewayPaymentLink,
        gatewayMerchantId: svc.gatewayMerchantId || workspace.gatewayMerchantId,
        paymentInstructions: svc.paymentInstructions || workspace.paymentInstructions,
      }
    : { ...workspace };
  const gatewayLink = payment.paymentMethod === "gateway" ? normalizePaymentLink(payment.gatewayPaymentLink) : "";
  const base = { payment, gatewayLink };
  if (svc.mode === "none")
    return { ...base, confirmationMode: globalMode === "deposit" ? "manual" : globalMode, required: false, amountMinor: null, error: "" };
  const required = svc.mode === "required" || globalMode === "deposit" || workspace.required;
  if (!required) return { ...base, confirmationMode: globalMode, required: false, amountMinor: null, error: "" };
  const method = svc.mode === "required" ? svc.method : workspace.method;
  const amount = svc.mode === "required" ? svc.amount : workspace.amount;
  const unit = svc.mode === "required" ? svc.unit : workspace.unit;
  const price = servicePriceMinor(service);
  if (!price)
    return { ...base, confirmationMode: "deposit", required: true, amountMinor: null, error: "برای دریافت بیعانه ابتدا قیمت معتبر خدمت را در پنل ثبت کن." };
  const configured = Number(depositDigits(amount));
  let amountMinor: number;
  if (method === "percentage") {
    if (!Number.isFinite(configured) || configured < 1 || configured > 100)
      return { ...base, confirmationMode: "deposit", required: true, amountMinor: null, error: "درصد بیعانه معتبر نیست؛ با مجموعه تماس بگیر." };
    amountMinor = Math.round(price * configured / 100);
  } else {
    if (!Number.isSafeInteger(configured) || configured < 1)
      return { ...base, confirmationMode: "deposit", required: true, amountMinor: null, error: "مبلغ بیعانه معتبر نیست؛ با مجموعه تماس بگیر." };
    amountMinor = configured * (unit === "ریال" ? 1 : 10);
  }
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > price)
    return { ...base, confirmationMode: "deposit", required: true, amountMinor: null, error: "مبلغ بیعانه باید بیشتر از صفر و کمتر یا مساوی مبلغ خدمت باشد." };
  const paymentError = validateDepositPayment(payment, false);
  if (paymentError)
    return { ...base, confirmationMode: "deposit", required: true, amountMinor: null, error: "اطلاعات پرداخت بیعانه توسط مجموعه کامل نشده است؛ لطفاً تماس بگیر." };
  return { ...base, confirmationMode: "deposit", required: true, amountMinor, error: "" };
}

// Sum over several services booked together (public page multi-service).
export function resolveServicesDeposit(data: any, services: any[]) {
  const parts = (services || []).map(service => ({ service, dep: resolveServiceDeposit(data, service) }));
  const requiredParts = parts.filter(p => p.dep.required);
  const error = requiredParts.find(p => p.dep.error)?.dep.error || "";
  const amountMinor = requiredParts.length && !error
    ? requiredParts.reduce((sum, p) => sum + Number(p.dep.amountMinor || 0), 0) : null;
  return {
    required: requiredParts.length > 0,
    amountMinor,
    error,
    parts,
    payment: requiredParts[0]?.dep.payment || sanitizeWorkspaceDeposit(data?.booking?.deposit),
    gatewayLink: requiredParts.find(p => p.dep.gatewayLink)?.dep.gatewayLink || "",
  };
}

export function depositInstructionsText(resolved: { payment: DepositPaymentConfig }, amountMinor: number | null): string {
  const cfg = resolved.payment;
  const lines = ["💳 بیعانه این نوبت: " + Number(amountMinor || 0).toLocaleString("fa-IR") + " ریال"];
  if (cfg.paymentMethod === "card") {
    lines.push("روش پرداخت: کارت‌به‌کارت");
    // Plain digits on their own line so the customer can long-press copy.
    if (cfg.cardNumber) lines.push("شماره کارت (برای کپی):\n" + (normalizeCardNumber(cfg.cardNumber) || cfg.cardNumber));
    if (cfg.accountName) lines.push("به نام: " + cfg.accountName);
    if (cfg.bankName) lines.push("بانک: " + cfg.bankName);
  } else if (cfg.paymentMethod === "gateway") {
    lines.push("روش پرداخت: درگاه پرداخت" + (cfg.gatewayProvider ? " (" + cfg.gatewayProvider + ")" : ""));
    const link = normalizePaymentLink(cfg.gatewayPaymentLink);
    if (link) lines.push("لینک پرداخت:\n" + link);
  } else {
    lines.push("روش پرداخت: نقدی / حضوری هنگام مراجعه");
  }
  if (cfg.paymentInstructions) lines.push(cfg.paymentInstructions);
  lines.push(cfg.paymentMethod === "cash"
    ? "پس از پرداخت حضوری، کد یا رسید را همین‌جا بفرست تا برای بررسی ثبت شود."
    : "پس از پرداخت، کد پیگیری را همین‌جا بفرست تا برای بررسی ثبت شود.");
  return lines.join("\n");
}
