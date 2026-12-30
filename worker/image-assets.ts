// Image validation/quota helpers ported from production branch
// api/_lib/image-assets.ts, adapted to workspace (tenant) scoping and the
// Worker runtime (Uint8Array + WebCrypto instead of Buffer/node:crypto).
export const MAX_IMAGE_BYTES = 300 * 1024;
// Production capped 5 images per bot; redesign catalogs hold many items, so
// the per-workspace cap is higher but still bounded.
export const MAX_IMAGES_PER_WORKSPACE = 100;

export function exceedsImageQuota(storedCount: number): boolean {
  return storedCount >= MAX_IMAGES_PER_WORKSPACE;
}

export type SupportedImage = {
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  extension: "jpg" | "png" | "webp";
};

export function detectImage(bytes: Uint8Array): SupportedImage {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return { mimeType: "image/jpeg", extension: "jpg" };
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  )
    return { mimeType: "image/png", extension: "png" };
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  )
    return { mimeType: "image/webp", extension: "webp" };
  throw new Error("فرمت تصویر باید JPEG، PNG یا WebP باشد.");
}

export function validateImage(bytes: Uint8Array): SupportedImage {
  if (!bytes.length) throw new Error("فایل تصویر خالی است.");
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error("حجم تصویر نباید بیشتر از ۳۰۰ کیلوبایت باشد.");
  return detectImage(bytes);
}

export function newImageKey(workspaceId: string, extension: string): string {
  return `workspaces/${workspaceId}/images/${crypto.randomUUID()}.${extension}`;
}

export async function imageSha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function decodeImageDataUrl(value: unknown): Uint8Array | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  const encoded = match ? match[1] : /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : null;
  if (!encoded || encoded.length > 420_000) return null;
  try {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

// Stored image references accepted in business config: legacy base64 data
// URLs (existing tenants) or the new object-storage serving path.
export function isStoredImageRef(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (/^data:image\/(?:jpeg|png|webp);base64,/.test(value) ||
      /^\/api\/workspace-images\/[0-9a-f-]{36}$/i.test(value))
  );
}
