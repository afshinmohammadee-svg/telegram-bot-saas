import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { bodyOf, db, json, requireUser } from "../_lib/server.js";
import { requireWorkspace, activeWorkspaceSubscription } from "../_lib/workspace-context.js";

const canManage = (role: string) => role === "owner" || role === "admin";
const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function httpsUrl(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url : null; }
  catch { return null; }
}
function hostMatches(host: string, domain: string) {
  const normalized = host.toLowerCase().replace(/^www\./,"");
  const expected = domain.toLowerCase().replace(/^www\./,"");
  return normalized === expected || normalized.endsWith("."+expected);
}
async function comparisonAllowed(workspaceId: string) {
  const [subscription, settings] = await Promise.all([
    activeWorkspaceSubscription(workspaceId),
    db.query("SELECT price_comparison_enabled FROM workspace_ai_settings WHERE workspace_id=$1",[workspaceId]),
  ]);
  const entitlement = subscription?.entitlement_snapshot.entitlements?.find((item:any)=>item.entitlement_key==="ai_price_comparison");
  return settings.rows[0]?.price_comparison_enabled === true && entitlement?.enabled === true;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await requireUser(req,res);
    if (!user) return;
    const workspace = await requireWorkspace(req,res,user.id);
    if (!workspace) return;
    if (!canManage(workspace.role)) return json(res,403,{error:"اجازه مدیریت منابع مقایسه قیمت را ندارید."});
    if (!await comparisonAllowed(workspace.id)) return json(res,403,{code:"price_comparison_disabled",error:"مقایسه قیمت باید در تنظیمات فعال باشد و پلن یا افزونه آن را پشتیبانی کند."});

    const rawResource = req.query.resource;
    const resource = Array.isArray(rawResource) ? rawResource[0] : rawResource;
    if (req.method === "GET") {
      const [sources, observations] = await Promise.all([
        db.query("SELECT id,source_name,domain,base_url,access_method,status,terms_confirmed_at,created_at FROM workspace_competitor_sources WHERE workspace_id=$1 ORDER BY created_at DESC",[workspace.id]),
        db.query(
          `SELECT o.id,o.catalog_item_id,c.name AS catalog_item_name,o.source_id,s.source_name,s.domain,
             o.external_product_name,o.external_product_url,o.variant_label,o.price_minor,o.currency,
             o.match_confidence,o.observed_at,o.expires_at,o.status
           FROM workspace_competitor_price_observations o
           JOIN workspace_catalog_items c ON c.id=o.catalog_item_id AND c.workspace_id=o.workspace_id
           JOIN workspace_competitor_sources s ON s.id=o.source_id AND s.workspace_id=o.workspace_id
           WHERE o.workspace_id=$1 ORDER BY o.observed_at DESC LIMIT 500`,
          [workspace.id],
        ),
      ]);
      return json(res,200,{sources:sources.rows,observations:observations.rows});
    }

    if (req.method === "POST" && resource === "source") {
      const body=bodyOf(req);
      const name=String(body.source_name??"").trim();
      const url=httpsUrl(body.base_url);
      const domain=String(body.domain??url?.hostname??"").trim().toLowerCase().replace(/^www\./,"");
      if (!name || name.length>120 || !url || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(domain) || !hostMatches(url.hostname,domain) || body.terms_confirmed!==true) {
        return json(res,400,{error:"نام، دامنه، نشانی HTTPS معتبر و تأیید رعایت شرایط استفاده الزامی است."});
      }
      const result=await db.query(
        `INSERT INTO workspace_competitor_sources(workspace_id,source_name,domain,base_url,access_method,terms_confirmed_at,created_by)
         VALUES($1,$2,$3,$4,'manual',now(),$5)
         ON CONFLICT(workspace_id,lower(domain)) DO UPDATE SET source_name=EXCLUDED.source_name,base_url=EXCLUDED.base_url,status='active',terms_confirmed_at=now(),updated_at=now()
         RETURNING id,source_name,domain,base_url,access_method,status,terms_confirmed_at,created_at`,
        [workspace.id,name,domain,url.toString(),user.id],
      );
      return json(res,201,{source:result.rows[0]});
    }

    if (req.method === "POST" && resource === "observation") {
      const body=bodyOf(req);
      const catalogItemId=String(body.catalog_item_id??"");
      const sourceId=String(body.source_id??"");
      const name=String(body.external_product_name??"").trim();
      const productUrl=httpsUrl(body.external_product_url);
      const variant=String(body.variant_label??"").trim();
      const price=Number(body.price_minor);
      const currency=String(body.currency??"").trim().toUpperCase();
      const confidence=Number(body.match_confidence??0.9);
      const source=await db.query("SELECT id,domain FROM workspace_competitor_sources WHERE id=$1 AND workspace_id=$2 AND status='active'",[sourceId,workspace.id]);
      const item=await db.query("SELECT id FROM workspace_catalog_items WHERE id=$1 AND workspace_id=$2 AND is_active=true",[catalogItemId,workspace.id]);
      if (!validId.test(catalogItemId)||!validId.test(sourceId)||!source.rowCount||!item.rowCount||!name||name.length>180||!productUrl||!hostMatches(productUrl.hostname,String(source.rows[0]?.domain??""))||variant.length>180||!Number.isSafeInteger(price)||price<0||!/^[A-Z]{3}$/.test(currency)||!Number.isFinite(confidence)||confidence<0||confidence>1) {
        return json(res,400,{error:"مشخصات مشاهده قیمت یا تطبیق محصول معتبر نیست؛ دامنه نشانی باید با منبع ثبت‌شده منطبق باشد."});
      }
      const observedAt=body.observed_at?new Date(String(body.observed_at)):new Date();
      const expiresAt=body.expires_at?new Date(String(body.expires_at)):new Date(observedAt.getTime()+7*86400000);
      if (!Number.isFinite(observedAt.getTime())||!Number.isFinite(expiresAt.getTime())||expiresAt<=observedAt||expiresAt.getTime()>observedAt.getTime()+30*86400000) {
        return json(res,400,{error:"بازه اعتبار قیمت باید حداکثر ۳۰ روز و پس از زمان مشاهده باشد."});
      }
      const result=await db.query(
        `INSERT INTO workspace_competitor_price_observations(workspace_id,catalog_item_id,source_id,external_product_name,external_product_url,variant_label,price_minor,currency,match_confidence,observed_at,expires_at,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING id,catalog_item_id,source_id,external_product_name,external_product_url,variant_label,price_minor,currency,match_confidence,observed_at,expires_at,status`,
        [workspace.id,catalogItemId,sourceId,name,productUrl.toString(),variant,price,currency,confidence,observedAt.toISOString(),expiresAt.toISOString(),user.id],
      );
      return json(res,201,{observation:result.rows[0]});
    }

    if (req.method === "PATCH") {
      const id=String(req.query.id??"");
      if (!validId.test(id)) return json(res,400,{error:"شناسه رکورد معتبر نیست."});
      if (resource==="source") {
        const status=String(bodyOf(req).status??"");
        if (!["active","paused"].includes(status)) return json(res,400,{error:"وضعیت منبع معتبر نیست."});
        const result=await db.query("UPDATE workspace_competitor_sources SET status=$3,updated_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING id,status",[id,workspace.id,status]);
        return result.rowCount?json(res,200,{source:result.rows[0]}):json(res,404,{error:"منبع پیدا نشد."});
      }
      const result=await db.query("UPDATE workspace_competitor_price_observations SET status='archived' WHERE id=$1 AND workspace_id=$2 RETURNING id,status",[id,workspace.id]);
      return result.rowCount?json(res,200,{observation:result.rows[0]}):json(res,404,{error:"مشاهده قیمت پیدا نشد."});
    }
    return json(res,405,{error:"Method not allowed"});
  } catch(error) {
    console.error("workspace_price_comparison_api_error",error);
    return json(res,500,{error:"عملیات مقایسه قیمت ناموفق بود."});
  }
}
