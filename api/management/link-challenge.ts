import { randomBytes } from "node:crypto";
import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { currentUser, db, json, sha256 } from "../_lib/server.js";

type Platform = "telegram" | "bale" | "rubika";
const platforms: Platform[] = ["telegram","bale","rubika"];

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return json(res,405,{error:"Method not allowed"});
  try {
    const user = await currentUser(req);
    if (!user) return json(res,401,{error:"برای ساخت کد اتصال ابتدا وارد حساب شو."});
    const body = req.body && typeof req.body === "object" ? req.body as Record<string,unknown> : {};
    const platform = String(body.platform ?? "") as Platform;
    if (!platforms.includes(platform)) return json(res,400,{error:"سکوی پیام‌رسان معتبر نیست."});
    const integration = await db.query(
      "SELECT bot_username,status FROM central_bot_integrations WHERE platform=$1 AND status IN ('connected','active')",
      [platform],
    );
    if (!integration.rowCount) return json(res,503,{error:`ربات مرکزی ${platform} هنوز توسط مدیر سامانه راه‌اندازی نشده است.`});
    const recent = await db.query(
      "SELECT count(*)::int AS total FROM telegram_link_challenges WHERE user_id=$1 AND created_at>now()-interval '10 minutes'",
      [user.id],
    );
    if (Number(recent.rows[0]?.total ?? 0) >= 5) return json(res,429,{error:"تعداد درخواست کد اتصال زیاد است؛ چند دقیقه دیگر دوباره تلاش کن."});
    const token = randomBytes(24).toString("base64url");
    await db.query(
      "INSERT INTO telegram_link_challenges(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '10 minutes')",
      [user.id,sha256(token)],
    );
    const username = typeof integration.rows[0].bot_username === "string" ? integration.rows[0].bot_username.replace(/^@/,"") : "";
    const url = platform === "telegram" && /^[A-Za-z0-9_]{5,32}$/.test(username)
      ? `https://t.me/${username}?start=${token}`
      : null;
    return json(res,201,{
      platform,botUsername:username || null,token,command:`/link ${token}`,url,expiresInSeconds:600,
      instructions:url
        ? "لینک را فقط در حساب تلگرام خودت باز کن و Start را بزن."
        : `ربات ${username ? "@"+username : "مرکزی"} را در پیام‌رسان باز کن و دستور نمایش‌داده‌شده را در گفتگوی خصوصی آن بفرست.`,
    });
  } catch (error) {
    console.error("management_link_challenge_error",error);
    return json(res,500,{error:"ساخت کد اتصال ناموفق بود."});
  }
}
