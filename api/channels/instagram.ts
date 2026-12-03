import { randomBytes } from "node:crypto";
import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { bodyOf, db, encryptToken, json, requireUser, sha256 } from "../_lib/server.js";
import { runtimeEnv } from "../_lib/cloudflare-context.js";
import { activeWorkspaceSubscription, requireWorkspace } from "../_lib/workspace-context.js";

type InstagramProfile = { id?: string; username?: string; name?: string };

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const workspace = await requireWorkspace(req, res, user.id);
    if (!workspace) return;
    if (workspace.role !== "owner" && workspace.role !== "admin") {
      return json(res, 403, { error: "فقط مالک یا مدیر فضای کاری می‌تواند کانال اینستاگرام را متصل کند." });
    }

    if (req.method === "GET") {
      const result = await db.query(
        `SELECT id,external_account_id,display_name,status,last_error,connected_at,created_at
           FROM channel_accounts
          WHERE workspace_id=$1 AND channel='instagram'
          ORDER BY created_at DESC`,
        [workspace.id],
      );
      return json(res, 200, { accounts: result.rows });
    }
    if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

    const body = bodyOf(req);
    const accountId = typeof body.instagramAccountId === "string" ? body.instagramAccountId.trim() : "";
    const pageAccessToken = typeof body.pageAccessToken === "string" ? body.pageAccessToken.trim() : "";
    const appSecret = typeof body.appSecret === "string" ? body.appSecret.trim() : "";
    const displayName = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 120) : "";
    if (!/^\d{5,30}$/.test(accountId) || pageAccessToken.length < 20 || appSecret.length < 16) {
      return json(res, 400, { error: "شناسه حساب اینستاگرام یا اطلاعات دسترسی معتبر نیست." });
    }

    const subscription = await activeWorkspaceSubscription(workspace.id);
    if (!subscription) return json(res, 403, { code: "workspace_subscription_inactive", error: "اشتراک یا دوره آزمایشی این فضای کاری فعال نیست." });

    const graphVersion = runtimeEnv("META_GRAPH_API_VERSION") || "v25.0";
    const profileUrl = new URL(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(accountId)}`);
    profileUrl.searchParams.set("fields", "id,username,name");
    profileUrl.searchParams.set("access_token", pageAccessToken);
    const profileResponse = await fetch(profileUrl);
    const profile = await profileResponse.json() as InstagramProfile & { error?: { message?: string } };
    if (!profileResponse.ok || profile.id !== accountId) {
      return json(res, 400, { error: profile.error?.message || "توکن به حساب اینستاگرام واردشده دسترسی ندارد." });
    }

    const verifyToken = randomBytes(32).toString("hex");
    const credentialsCiphertext = encryptToken(JSON.stringify({
      appSecret,
      pageAccessToken,
      instagramAccountId: accountId,
      graphApiVersion: graphVersion,
    }));
    const saved = await db.query(
      `INSERT INTO channel_accounts
        (workspace_id,channel,external_account_id,display_name,credentials_ciphertext,webhook_secret_hash,status,connected_at,last_error)
       VALUES ($1,'instagram',$2,$3,$4,$5,'active',now(),NULL)
       ON CONFLICT (workspace_id,channel,external_account_id) DO UPDATE SET
         display_name=EXCLUDED.display_name,
         credentials_ciphertext=EXCLUDED.credentials_ciphertext,
         webhook_secret_hash=EXCLUDED.webhook_secret_hash,
         status='active',
         connected_at=now(),
         last_error=NULL,
         updated_at=now()
       RETURNING id,external_account_id,display_name,status,connected_at`,
      [workspace.id,accountId,displayName || profile.username || profile.name || "Instagram",credentialsCiphertext,sha256(verifyToken)],
    );
    await db.query(
      `INSERT INTO audit_logs(actor_user_id,target_user_id,action,metadata)
       VALUES($1,$1,'channel.instagram_connected',$2::jsonb)`,
      [user.id,JSON.stringify({ workspaceId: workspace.id, channelAccountId: saved.rows[0].id, externalAccountId: accountId })],
    );
    return json(res, 201, {
      account: saved.rows[0],
      webhook: {
        url: `${(runtimeEnv("APP_URL") || runtimeEnv("BETTER_AUTH_URL") || "").replace(/\/$/, "")}/api/instagram/webhook`,
        verifyToken,
        note: "Verify token را فقط هنگام تنظیم Webhooks در Meta Developer Dashboard وارد کنید. App Secret و Page Access Token به‌صورت رمز‌شده ذخیره شده‌اند.",
      },
    });
  } catch (error) {
    console.error("instagram_channel_connect_error", error instanceof Error ? error.message : "unknown error");
    return json(res, 500, { error: "اتصال حساب اینستاگرام ناموفق بود." });
  }
}
