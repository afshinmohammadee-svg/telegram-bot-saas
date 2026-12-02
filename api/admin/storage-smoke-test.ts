import { randomBytes } from "node:crypto";
import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { json, requireUser } from "../_lib/server.js";
import { runtimeEnv } from "../_lib/cloudflare-context.js";
import { deleteImage, getImage, putImage } from "../_lib/object-storage.js";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
  const actor = await requireUser(_req, res);
  if (!actor) return;
  if (actor.role !== "super_admin") return json(res, 403, { error: "دسترسی مدیر کل لازم است." });
  if (runtimeEnv("DEPLOY_ENV") !== "production") return json(res, 403, { error: "این آزمون فقط در Cloudflare Production مجاز است." });

  const key = `__cloudflare-smoke-tests__/${randomBytes(16).toString("hex")}.txt`;
  const expected = Buffer.from("cloudflare-neon-storage-smoke-test-v1", "utf8");
  let write = false;
  let read = false;
  let remove = false;

  try {
    await putImage(key, expected, "text/plain");
    write = true;
    const actual = await getImage(key);
    read = actual.equals(expected);
    if (!read) throw new Error("Storage read-back mismatch");
    await deleteImage(key);
    remove = true;
    return json(res, 200, { ok: true, write, read, delete: remove });
  } catch {
    if (write && !remove) {
      try {
        await deleteImage(key);
        remove = true;
      } catch {
        // Report cleanup failure without exposing the object key or storage details.
      }
    }
    return json(res, 502, { ok: false, write, read, delete: remove, error: "آزمون ذخیره‌سازی کامل نشد." });
  }
}
