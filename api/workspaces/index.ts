import { randomUUID } from "node:crypto";
import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { bodyOf, db, json, requireUser } from "../_lib/server.js";
import { ownerEligibilityHash } from "../_lib/trial-eligibility.js";

const PROFILE_TYPES = new Set(["insurance", "services", "products"]);

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await requireUser(req, res);
    if (!user) return;

    if (req.method === "GET") {
      const result = await db.query(
        `SELECT w.id,w.name,w.slug,w.status,w.locale,w.timezone,wm.role,
                COALESCE(array_agg(DISTINCT bp.profile_type) FILTER (WHERE bp.profile_type IS NOT NULL), ARRAY[]::text[]) AS profile_types,
                sub.status AS subscription_status,sub.current_period_ends_at
           FROM workspaces w
           JOIN workspace_members wm ON wm.workspace_id=w.id AND wm.user_id=$1
           LEFT JOIN business_profiles bp ON bp.workspace_id=w.id AND bp.is_active=true
           LEFT JOIN LATERAL (
             SELECT status,current_period_ends_at
               FROM workspace_subscriptions
              WHERE workspace_id=w.id
              ORDER BY created_at DESC LIMIT 1
           ) sub ON true
          GROUP BY w.id,wm.role,sub.status,sub.current_period_ends_at
          ORDER BY w.created_at DESC`,
        [user.id],
      );
      return json(res, 200, { workspaces: result.rows });
    }

    if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

    const body = bodyOf(req);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const rawProfiles = body.profileTypes;
    if (name.length < 1 || name.length > 160 || !Array.isArray(rawProfiles) || rawProfiles.length < 1 || rawProfiles.length > 3) {
      return json(res, 400, { error: "نام کسب‌وکار و حداقل یک نوع پنل معتبر لازم است." });
    }
    const profileTypes = [...new Set(rawProfiles.filter((value): value is string => typeof value === "string"))];
    if (profileTypes.length !== rawProfiles.length || profileTypes.some((value) => !PROFILE_TYPES.has(value))) {
      return json(res, 400, { error: "نوع پنل انتخاب‌شده معتبر نیست." });
    }
    if (typeof user.email !== "string" || !user.email.includes("@")) {
      return json(res, 400, { error: "برای فعال‌سازی آزمایش، ایمیل معتبر حساب لازم است." });
    }

    let ownerEligibilityHashForUser: string;
    try {
      ownerEligibilityHashForUser = ownerEligibilityHash(user.email);
    } catch {
      return json(res, 503, { error: "سرویس فعال‌سازی آزمایش هنوز پیکربندی نشده است." });
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");

      const newClaim = await client.query(
        `INSERT INTO trial_claims (owner_eligibility_hash,owner_user_id,profile_types,status)
         VALUES ($1,$2,$3,'active')
         ON CONFLICT (owner_eligibility_hash) DO NOTHING
         RETURNING id`,
        [ownerEligibilityHashForUser, user.id, profileTypes],
      );
      let claimId: string;
      if (newClaim.rowCount) {
        claimId = newClaim.rows[0].id;
      } else {
        const existingClaim = await client.query(
          `SELECT id,status,ends_at,workspace_id FROM trial_claims
            WHERE owner_eligibility_hash=$1 FOR UPDATE`,
          [ownerEligibilityHashForUser],
        );
        const exception = existingClaim.rows[0];
        if (!exception || exception.status !== "exception_granted" ||
            new Date(exception.ends_at).getTime() <= Date.now() || exception.workspace_id) {
          await client.query("ROLLBACK");
          return json(res, 409, { error: "سهمیه آزمایش رایگان این مالک قبلاً استفاده شده است." });
        }
        claimId = exception.id;
        await client.query(
          "UPDATE trial_claims SET owner_user_id=$2,profile_types=$3,updated_at=now() WHERE id=$1",
          [claimId, user.id, profileTypes],
        );
      }

      const planResult = await client.query(
        `SELECT id,code,features,max_bots,max_menus,max_visitors
           FROM license_plans WHERE code='trial-3d' AND is_active=true LIMIT 1`,
      );
      if (!planResult.rowCount) {
        await client.query("ROLLBACK");
        return json(res, 503, { error: "پلن آزمایشی هنوز آماده فعال‌سازی نیست." });
      }
      const plan = planResult.rows[0];
      const entitlementResult = await client.query(
        `SELECT entitlement_key,quantity_limit,enabled,configuration
           FROM plan_entitlements WHERE plan_id=$1 ORDER BY entitlement_key`,
        [plan.id],
      );
      const entitlementSnapshot = {
        planCode: plan.code,
        features: plan.features,
        limits: {
          maxBots: plan.max_bots,
          maxMenus: plan.max_menus,
          maxVisitors: plan.max_visitors,
        },
        entitlements: entitlementResult.rows,
      };

      const slug = `ws-${randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const workspaceResult = await client.query(
        `INSERT INTO workspaces (owner_user_id,name,slug)
         VALUES ($1,$2,$3) RETURNING id,name,slug,status,created_at`,
        [user.id, name, slug],
      );
      const workspace = workspaceResult.rows[0];

      await client.query(
        `INSERT INTO workspace_members (workspace_id,user_id,role)
         VALUES ($1,$2,'owner')`,
        [workspace.id, user.id],
      );

      for (const profileType of profileTypes) {
        await client.query(
          `INSERT INTO business_profiles (workspace_id,profile_type,display_name)
           VALUES ($1,$2,$3)`,
          [workspace.id, profileType, name],
        );
      }

      await client.query(
        `UPDATE trial_claims
            SET workspace_id=$2,entitlement_snapshot=$3::jsonb,ends_at=now()+interval '3 days',updated_at=now()
          WHERE id=$1`,
        [claimId, workspace.id, JSON.stringify(entitlementSnapshot)],
      );

      const subscription = await client.query(
        `INSERT INTO workspace_subscriptions (
           workspace_id,plan_id,status,billing_interval,price_snapshot,entitlement_snapshot,
           starts_at,current_period_starts_at,current_period_ends_at,trial_claim_id,created_by
         )
         VALUES ($1,$2,'trialing','trial','{"amountMinor":0,"currency":null,"planCode":"trial-3d"}'::jsonb,
                 $3::jsonb,now(),now(),now()+interval '3 days',$4,$5)
         RETURNING id,status,current_period_ends_at`,
        [workspace.id, plan.id, JSON.stringify(entitlementSnapshot), claimId, user.id],
      );

      await client.query(
        `INSERT INTO trial_events (trial_claim_id,event_type,actor_user_id,reason,metadata)
         VALUES ($1,'started',$2,'workspace activation',$3::jsonb)`,
        [claimId, user.id, JSON.stringify({ workspaceId: workspace.id, profileTypes, planCode: plan.code })],
      );

      await client.query("COMMIT");
      return json(res, 201, {
        workspace: { ...workspace, profileTypes },
        subscription: subscription.rows[0],
        trial: { status: "active", endsAt: subscription.rows[0].current_period_ends_at },
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      console.error("workspace_activation_error", error instanceof Error ? error.message : "unknown error");
      return json(res, 500, { error: "ساخت کسب‌وکار و فعال‌سازی آزمایش ناموفق بود." });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("workspaces_api_error", error instanceof Error ? error.message : "unknown error");
    return json(res, 500, { error: "دریافت یا ساخت کسب‌وکار ناموفق بود." });
  }
}
