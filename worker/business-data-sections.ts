export const BUSINESS_DATA_SECTIONS: Record<string, string[]> = {
  menu: ["menuItems"],
  catalog: ["catalogItems", "catalogCategories", "catalogCategoriesManaged"],
  knowledge: ["knowledgeItems"],
  booking: ["booking"],
  settings: ["businessInfo", "hours", "botBanner"],
};
export function sectionKeys(section: unknown): string[] | null {
  return typeof section === "string" && BUSINESS_DATA_SECTIONS[section]
    ? BUSINESS_DATA_SECTIONS[section]
    : null;
}
/** Merge only the given section keys from `incoming` onto `existing`. */
export function mergeBusinessDataSection(
  existing: Record<string, any>,
  incoming: Record<string, any>,
  section: string,
): Record<string, any> {
  const keys = sectionKeys(section);
  if (!keys) throw new Error("unknown section");
  const merged = { ...existing };
  for (const k of keys) if (k in incoming) merged[k] = incoming[k];
  return merged;
}
export function businessDataVersion(data: any): number {
  const v = Number(data?._version);
  return Number.isSafeInteger(v) && v >= 0 ? v : 0;
}
/** Collect data:image values in catalog/category/banner image fields. */
export function collectBase64Images(data: any): Set<string> {
  const out = new Set<string>();
  const add = (v: any) => { if (typeof v === "string" && v.startsWith("data:image/")) out.add(v); };
  add(data?.botBanner);
  for (const i of data?.catalogItems || []) add(i?.image);
  for (const c of data?.catalogCategories || []) add(c?.image);
  return out;
}
/** New base64 images not already stored (legacy ones may stay). */
export function newBase64Images(existing: any, incoming: any): string[] {
  const old = collectBase64Images(existing);
  return [...collectBase64Images(incoming)].filter((v) => !old.has(v));
}
