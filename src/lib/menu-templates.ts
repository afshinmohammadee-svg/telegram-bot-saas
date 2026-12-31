import type { MenuActionType } from "./menu-actions";

export type MenuTemplateItem = {
  id: string;
  title: string;
  description: string;
  parent: string;
  parentId: string;
  actionType: MenuActionType;
  actionValue: string;
  sourceType: string;
  sourceId: string;
  titleOverride: boolean;
  sortOrder: number;
  enabled: boolean;
};

export const MENU_TEMPLATE_INDUSTRIES = [
  { value: "beauty", label: "سالن زیبایی" },
  { value: "shop", label: "فروشگاه" },
  { value: "clinic", label: "کلینیک" },
  { value: "restaurant", label: "رستوران" },
  { value: "education", label: "آموزشگاه" },
  { value: "insurance", label: "بیمه" },
  { value: "realestate", label: "املاک" },
  { value: "general", label: "عمومی" },
] as const;

type Spec = [title: string, actionType: MenuActionType, description?: string, actionValue?: string];

const TEMPLATES: Record<string, Spec[]> = {
  beauty: [
    ["💇‍♀️ خدمات سالن", "industry_records"],
    ["📅 رزرو نوبت", "booking"],
    ["🗓️ نوبت‌های من", "my_bookings"],
    ["🕐 ساعات کاری", "hours"],
    ["📍 آدرس سالن", "location"],
    ["☎️ تماس با سالن", "phone"],
    ["💬 صحبت با پشتیبانی", "human_support"],
  ],
  shop: [
    ["🛍️ مشاهده محصولات", "industry_records"],
    ["🧾 ثبت سفارش", "order"],
    ["🚚 پیگیری سفارش", "order_tracking"],
    ["🕐 ساعات کاری", "hours"],
    ["📍 آدرس فروشگاه", "location"],
    ["☎️ تماس با فروشگاه", "phone"],
    ["💬 صحبت با پشتیبانی", "human_support"],
  ],
  clinic: [
    ["🩺 خدمات پزشکی", "industry_records"],
    ["📅 رزرو ویزیت", "booking"],
    ["🗓️ نوبت‌های من", "my_bookings"],
    ["🕐 ساعات کاری", "hours"],
    ["📍 آدرس کلینیک", "location"],
    ["☎️ تماس با کلینیک", "phone"],
    ["💬 صحبت با پشتیبانی", "human_support"],
  ],
  restaurant: [
    ["🍽️ مشاهده منو", "industry_records"],
    ["🧾 ثبت سفارش", "order"],
    ["🚚 پیگیری سفارش", "order_tracking"],
    ["📅 رزرو میز", "booking"],
    ["🕐 ساعات کاری", "hours"],
    ["📍 آدرس رستوران", "location"],
    ["☎️ تماس با رستوران", "phone"],
    ["💬 صحبت با پشتیبانی", "human_support"],
  ],
  education: [
    ["🎓 دوره‌های آموزشی", "industry_records"],
    ["📝 ثبت‌نام و مشاوره", "custom_message", "برای ثبت‌نام یا مشاوره، نام دوره و شماره تماس‌تان را همین‌جا بفرستید تا کارشناسان ما با شما تماس بگیرند."],
    ["🕐 ساعات کاری", "hours"],
    ["📍 آدرس آموزشگاه", "location"],
    ["☎️ تماس با آموزشگاه", "phone"],
    ["💬 صحبت با پشتیبانی", "human_support"],
  ],
  insurance: [
    ["🛡️ طرح‌ها و خدمات بیمه‌ای", "industry_records"],
    ["📝 درخواست مشاوره و صدور", "custom_message", "برای مشاوره و صدور بیمه‌نامه، نوع بیمه و شماره تماس‌تان را همین‌جا بفرستید تا کارشناس با شما تماس بگیرد."],
    ["🕐 ساعات کاری", "hours"],
    ["📍 آدرس دفتر", "location"],
    ["☎️ تماس با کارشناس", "phone"],
    ["💬 صحبت با پشتیبانی", "human_support"],
  ],
  realestate: [
    ["🏠 فایل‌های املاک", "industry_records"],
    ["📝 ثبت درخواست خرید/اجاره", "custom_message", "برای ثبت درخواست، محدوده، متراژ و بودجه مدنظرتان را همین‌جا بفرستید تا مشاوران ما فایل‌های مناسب را معرفی کنند."],
    ["📅 رزرو بازدید", "booking"],
    ["🗓️ بازدیدهای من", "my_bookings"],
    ["🕐 ساعات کاری", "hours"],
    ["📍 آدرس دفتر", "location"],
    ["☎️ تماس با دفتر", "phone"],
    ["💬 صحبت با پشتیبانی", "human_support"],
  ],
  general: [
    ["ℹ️ خدمات و اطلاعات", "industry_records"],
    ["🕐 ساعات کاری", "hours"],
    ["📍 آدرس ما", "location"],
    ["☎️ تماس با ما", "phone"],
    ["💬 صحبت با پشتیبانی", "human_support"],
  ],
};

export function buildIndustryMenuTemplate(industry: string, makeId: () => string): MenuTemplateItem[] {
  const specs = TEMPLATES[industry] || TEMPLATES.general;
  return specs.map(([title, actionType, description = "", actionValue = ""], index) => ({
    id: makeId(),
    title,
    description,
    parent: "",
    parentId: "",
    actionType,
    actionValue,
    sourceType: actionType === "catalog_category" ? "catalog_category" : "",
    sourceId: "",
    titleOverride: true,
    sortOrder: index,
    enabled: true,
  }));
}

/** Normalize a user-entered link; returns "" when it is not a safe http(s) URL. */
export function normalizeMenuUrl(value: string): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const candidate = /^https?:\/\//i.test(raw) ? raw : "https://" + raw;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (!url.hostname.includes(".")) return "";
    return url.toString();
  } catch {
    return "";
  }
}

export function normalizeMenuPhone(value: string): string {
  const digits = String(value || "").replace(/[۰-۹٠-٩]/g, (d) => {
    const fa = "۰۱۲۳۴۵۶۷۸۹".indexOf(d);
    return String(fa >= 0 ? fa : "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  }).replace(/[^\d+]/g, "");
  return /^\+?\d{7,15}$/.test(digits) ? digits : "";
}

export function menuLocationUrl(value: string): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const url = normalizeMenuUrl(raw);
  if (url) return url;
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(raw);
}
