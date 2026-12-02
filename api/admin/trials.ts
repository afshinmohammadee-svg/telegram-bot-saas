import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { bodyOf, db, json, requireUser } from "../_lib/server.js";
import { ownerEligibilityHash } from "../_lib/trial-eligibility.js";

const ALLOWED_PROFILES = new Set(["insurance", "services", "products"]);

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const actor = await requireUser(req, res);
    if (!actor) return;
    if (actor.role !== "super_admin") return json(res, 403, { error: "دسترسی مدیر کل لازم است." });
    if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

    const body = bodyOf(req);
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!userId || !workspaceId || reason.length < 5 || reason.length > 1000) {
      return json(res, 400, { error: "شناسه کاربر، کسب‌وکار و دلیل معتبر برای استثنا لازم است." });
    }

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const target = await client.query(
        `SELECT id,email FROM "user" WHERE id=$1 AND role<>'super_admin' FOR UPDATE`,
        [userId],
      );
      if (!target.rowCount || typeof target.rows[0].email !== "string") {
        await client.query("ROLLBACK");
        return json(res, 404, { error: "کاربر هدف پیدا نشد." });
      }
      const workspace = await client.query(
        "SELECT id,owner_user_id FROM workspaces WHERE id=$1 FOR UPDATE",
        [workspaceId],
      );
      if (!workspace.rowCount || workspace.rows[0].owner_user_id !== userId) {
        await client.query("ROLLBACK");
        return json(res, 404, { error: "کسب‌وکار متعلق به کاربر هدف نیست یا پیدا نشد." });
      }

      const hash = ownerEligibilityHash(target.rows[0].email);
      const existing = await client.query(
        "SELECT id,profile_types FROM trial_claims WHERE owner_eligibility_hash=$1 FOR UPDATE",
        [hash],
      );
      const profileTypes = Array.isArray(body.profileTypes)
        ? [...new Set(body.profileTypes.filter((value): value is string => typeof value === "string"))]
        : existing.rows[0]?.profile_types;
      if (!Array.isArray(profileTypes) || profileTypes.length < 1 ||
          profileTypes.some((value) => !ALLOWED_PROFILES.has(value))) {
        await client.query("ROLLBACK");
        return json(res, 400, { error: "نوع پنل برای استثنا معتبر نیست." });
      }

      const planResult = await client.query(
        "SELECT id,code,features,max_bots,max_menus,max_visitors FROM license_plans WHERE code='trial-3d' AND is_active=true LIMIT 1",
      );
      if (!planResult.rowCount) {
        await client.query("ROLLBACK");
        return json(res, 503, { error: "پلن آزمایشی هنوز آماده نیست." });
      }
      const plan = planResult.rows[0];
      const entitlements = await client.query(
        "SELECT entitlement_key,quantity_limit,enabled,configuration FROM plan_entitlements WHERE plan_id=$1 ORDER BY entitlement_key",
        [plan.id],
      );
      const snapshot = {
        planCode: plan.code,
        features: plan.features,
        limits: { maxBots: plan.max_bots, maxMenus: plan.max_menus, maxVisitors: plan.max_visitors },
        entitlements: entitlements.rows,
      };

      let claimId: string;
      if (existing.rowCount) {
        claimId = existing.rows[0].id;
        await client.query(
          `UPDATE trial_claims
              SET workspace_id=$2,owner_user_id=$3,profile_types=$4,status='exception_granted',
                  started_at=now(),ends_at=now()+interval '3 days',ended_at=NULL,
                  entitlement_snapshot=$5::jsonb,exception_reason=$6,exception_granted_by=$7,updated_at=now()
            WHERE id=$1`,
          [claimId, workspaceId, userId, profileTypes, JSON.stringify(snapshot), reason, actor.id],
        );
      } else {
        const inserted = await client.query(
          `INSERT INTO trial_claims (
             owner_eligibility_hash,workspace_id,owner_user_id,profile_types,status,
             started_at,ends_at,entitlement_snapshot,exception_reason,exception_granted_by
           )
           VALUES ($1,$2,$3,$4,'exception_granted',now(),now()+interval '3 days',$5::jsonb,$6,$7)
           RETURNING id`,
          [hash, workspaceId, userId, profileTypes, JSON.stringify(snapshot), reason, actor.id],
        );
        claimId = inserted.rows[0].id;
      }

      const currentSubscription = await client.query(
        `SELECT id FROM workspace_subscriptions
          WHERE workspace_id=$1 AND status IN ('trialing','pending','active','past_due','suspended')
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [workspaceId],
      );
      if (currentSubscription.rowCount) {
        await client.query(
          `UPDATE workspace_subscriptions
              SET plan_id=$2,status='trialing',billing_interval='trial',
                  price_snapshot='{"amountMinor":0,"currency":null,"planCode":"trial-3d","exception":true}'::jsonb,
                  entitlement_snapshot=$3::jsonb,starts_at=now(),current_period_starts_at=now(),
                  current_period_ends_at=now()+interval '3 days',trial_claim_id=$4,created_by=$5,updated_at=now()
            WHERE id=$1`,
          [currentSubscription.rows[0].id, plan.id, JSON.stringify(snapshot), claimId, actor.id],
        );
      } else {
        await client.query(
          `INSERT INTO workspace_subscriptions (
             workspace_id,plan_id,status,billing_interval,price_snapshot,entitlement_snapshot,
             starts_at,current_period_starts_at,current_period_ends_at,trial_claim_id,created_by
           )
           VALUES ($1,$2,'trialing','trial',
             '{"amountMinor":0,"currency":null,"planCode":"trial-3d","exception":true}'::jsonb,
             $3::jsonb,now(),now(),now()+interval '3 days',$4,$5)`,
          [workspaceId, plan.id, JSON.stringify(snapshot), claimId, actor.id],
        );
      }

      await client.query(
        `INSERT INTO trial_events (trial_claim_id,event_type,actor_user_id,reason,metadata)
         VALUES ($1,'exception_granted',$2,$3,$4::jsonb)`,
        [claimId, actor.id, reason, JSON.stringify({ userId, workspaceId, profileTypes, planCode: plan.code })],
      );
      await client.query(
        "INSERT INTO audit_logs(actor_user_id,target_user_id,action,metadata) VALUES($1,$2,'trial.exception_granted',$3::jsonb)",
        [actor.id, userId, JSON.stringify({ workspaceId, claimId, reason, endsInDays: 3 })],
      );

      await client.query("COMMIT");
      return json(res, 200, { success: true, claimId, workspaceId, status: "exception_granted", durationDays: 3 });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      console.error("admin_trial_exception_error", error instanceof Error ? error.message : "unknown error");
      return json(res, 500, { error: "ثبت استثنای آزمایش ناموفق بود." });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("admin_trials_api_error", error instanceof Error ? error.message : "unknown error");
    return json(res, 500, { error: "عملیات مدیریت آزمایش ناموفق بود." });
  }
}
