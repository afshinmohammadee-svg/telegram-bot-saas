export const MENU_ACTION_TYPES = [
  "custom_message",
  "catalog",
  "catalog_category",
  "booking",
  "my_bookings",
  "order",
  "order_tracking",
  "contact",
  "hours",
  "storefront",
  "industry_records",
  "url",
  "phone",
  "location",
  "human_support",
] as const;

export type MenuActionType = typeof MENU_ACTION_TYPES[number];

export function isMenuActionType(value: unknown): value is MenuActionType {
  return typeof value === "string" && (MENU_ACTION_TYPES as readonly string[]).includes(value);
}

/** Only actions with an implemented manual-menu resolver are exposed to owners. */
export const MENU_ACTION_OPTIONS = [
  { value: "custom_message", label: "نمایش توضیح اختصاصی" },
  { value: "catalog_category", label: "نمایش محصولات یک دسته‌بندی" },
  { value: "booking", label: "شروع رزرو و نوبت‌دهی" },
  { value: "my_bookings", label: "نمایش رزروهای من" },
  { value: "order", label: "شروع ثبت سفارش" },
  { value: "order_tracking", label: "پیگیری سفارش" },
  { value: "industry_records", label: "نمایش اطلاعات صنفی" },
  { value: "contact", label: "اطلاعات تماس" },
  { value: "hours", label: "ساعات کاری" },
  { value: "storefront", label: "صفحه عمومی کسب‌وکار" },
  { value: "url", label: "باز کردن لینک (سایت/اینستاگرام/پرداخت)" },
  { value: "phone", label: "تماس تلفنی" },
  { value: "location", label: "موقعیت و آدرس روی نقشه" },
  { value: "human_support", label: "صحبت با پشتیبانی انسانی" },
] as const;
