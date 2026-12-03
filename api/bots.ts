import { Pool } from "pg";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../src/lib/auth.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not configured");

const globalForPool = globalThis as typeof globalThis & { botPool?: Pool };
const pool = globalForPool.botPool ?? new Pool({
  connectionString,
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
  ssl: connectionString.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined,
});
if (process.env.NODE_ENV !== "production") globalForPool.botPool = pool;

const allowedTemplates = new Set([
  "insurance", "realestate", "beauty", "shop", "clinic", "education", "restaurant", "general",
]);

function send(res: any, status: number, body: unknown) {
  return res.status(status).json(body);
}

export default async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "PUT") {
    res.setHeader("Allow", "GET, POST, PUT");
    return send(res, 405, { error: "روش درخواست پشتیبانی نمی‌شود." });
  }

  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    const userId = session?.user?.id;
    if (!userId) return send(res, 401, { error: "برای ادامه ابتدا وارد حساب شو." });

    if (req.method === "GET") {
      const result = await pool.query(
        `SELECT id, display_name, template_key, business_name, config, status, created_at, updated_at
         FROM public.bots WHERE owner_id = $1 ORDER BY created_at DESC`,
        [userId],
      );
      return send(res, 200, { bots: result.rows });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const templateKey = typeof body.templateKey === "string" ? body.templateKey : "";
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    const businessName = typeof body.businessName === "string" ? body.businessName.trim() : "";
    const website = typeof body.website === "string" ? body.website.trim() : "";

    if (!allowedTemplates.has(templateKey)) return send(res, 400, { error: "قالب انتخاب‌شده معتبر نیست." });
    if (!displayName || displayName.length > 80) return send(res, 400, { error: "نام دستیار باید بین ۱ تا ۸۰ نویسه باشد." });
    if (businessName.length > 120) return send(res, 400, { error: "نام کسب‌وکار بیش از حد طولانی است." });
    if (website.length > 300 || (website && !/^https?:\/\//i.test(website))) {
      return send(res, 400, { error: "آدرس وب‌سایت باید با https:// یا http:// شروع شود." });
    }

    const capabilities = Array.isArray(body.capabilities)
      ? body.capabilities.filter((value: unknown) => typeof value === "string").slice(0, 20)
      : [];
    const faqs = Array.isArray(body.faqs)
      ? body.faqs.filter((value: unknown) => typeof value === "string").slice(0, 30)
      : [];
    const greeting = typeof body.greeting === "string" ? body.greeting.slice(0, 1000) : "";

    const values = [displayName, templateKey, businessName || null, JSON.stringify({ website, capabilities, faqs, greeting }), userId];
    if (req.method === "PUT") {
      const updated = await pool.query(
        `UPDATE public.bots
         SET display_name = $1, template_key = $2, business_name = $3, config = $4::jsonb, updated_at = now()
         WHERE owner_id = $5
         RETURNING id, display_name, template_key, business_name, config, status, created_at, updated_at`,
        values,
      );
      if (!updated.rowCount) return send(res, 404, { error: "هنوز رباتی برای ویرایش وجود ندارد." });
      return send(res, 200, { bot: updated.rows[0] });
    }

    const result = await pool.query(
      `INSERT INTO public.bots (owner_id, display_name, template_key, business_name, config, status)
       VALUES ($5, $1, $2, $3, $4::jsonb, 'pending')
       RETURNING id, display_name, template_key, business_name, config, status, created_at, updated_at`,
      values,
    );
    return send(res, 201, { bot: result.rows[0] });
  } catch (error: any) {
    if (error?.code === "23505") {
      return send(res, 409, { error: "برای این حساب قبلاً یک ربات ساخته شده است. از بخش ربات‌های من آن را مدیریت کن." });
    }
    console.error("bots API error", error);
    return send(res, 500, { error: "ذخیره اطلاعات انجام نشد. کمی بعد دوباره تلاش کن." });
  }
}
