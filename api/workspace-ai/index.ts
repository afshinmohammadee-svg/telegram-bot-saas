import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { bodyOf, db, json, requireUser } from "../_lib/server.js";
import { requireWorkspace, activeWorkspaceSubscription } from "../_lib/workspace-context.js";

const canManage = (role: string) => role === "owner" || role === "admin";
const validTypes = new Set(["general","insurance_product","service","faq","policy"]);

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const workspace = await requireWorkspace(req, res, user.id);
    if (!workspace) return;
    if (!canManage(workspace.role)) return json(res, 403, { error: "اجازه مدیریت تنظیمات هوش مصنوعی را ندارید." });

    const rawResource = req.query.resource;
    const resource = Array.isArray(rawResource) ? rawResource[0] : rawResource;
    if (resource === "knowledge") {
      if (req.method === "GET") {
        const result = await db.query(
          "SELECT id,document_type,title,content,status,created_at,updated_at FROM workspace_knowledge_documents WHERE workspace_id=$1 ORDER BY updated_at DESC LIMIT 200",
          [workspace.id],
        );
        return json(res, 200, { documents: result.rows });
      }
      if (req.method === "POST") {
        const body = bodyOf(req);
        const title = String(body.title ?? "").trim();
        const content = String(body.content ?? "").trim();
        const type = String(body.document_type ?? "general");
        if (!title || title.length > 180 || !content || content.length > 30000 || !validTypes.has(type)) {
          return json(res, 400, { error: "عنوان، متن یا نوع سند معتبر نیست." });
        }
        const result = await db.query(
          "INSERT INTO workspace_knowledge_documents(workspace_id,document_type,title,content,status,created_by,updated_by) VALUES($1,$2,$3,$4,'draft',$5,$5) RETURNING id,document_type,title,content,status,created_at,updated_at",
          [workspace.id,type,title,content,user.id],
        );
        return json(res, 201, { document: result.rows[0] });
      }
      const rawId = req.query.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;
      if (!id) return json(res, 400, { error: "شناسه سند الزامی است." });
      if (req.method === "PATCH") {
        const body = bodyOf(req);
        const title = typeof body.title === "string" ? body.title.trim() : null;
        const content = typeof body.content === "string" ? body.content.trim() : null;
        const type = typeof body.document_type === "string" ? body.document_type : null;
        const status = typeof body.status === "string" ? body.status : null;
        if ((title !== null && (!title || title.length > 180)) ||
            (content !== null && (!content || content.length > 30000)) ||
            (type !== null && !validTypes.has(type)) ||
            (status !== null && !["draft","active","archived"].includes(status))) {
          return json(res, 400, { error: "مقادیر ویرایش سند معتبر نیستند." });
        }
        const result = await db.query(
          "UPDATE workspace_knowledge_documents SET title=COALESCE($3,title),content=COALESCE($4,content),document_type=COALESCE($5,document_type),status=COALESCE($6,status),updated_by=$7,updated_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING id,document_type,title,content,status,created_at,updated_at",
          [id,workspace.id,title,content,type,status,user.id],
        );
        return result.rowCount ? json(res, 200, { document: result.rows[0] }) : json(res, 404, { error: "سند پیدا نشد." });
      }
      if (req.method === "DELETE") {
        const result = await db.query("DELETE FROM workspace_knowledge_documents WHERE id=$1 AND workspace_id=$2 RETURNING id",[id,workspace.id]);
        return result.rowCount ? json(res, 200, { success: true }) : json(res, 404, { error: "سند پیدا نشد." });
      }
      return json(res, 405, { error: "Method not allowed" });
    }

    if (req.method === "GET") {
      const result = await db.query(
        "SELECT enabled,provider,model,system_prompt,fallback_behavior,confidence_threshold,allowed_profile_types,allowed_topics,catalog_answers_enabled,price_comparison_enabled,out_of_scope_behavior,updated_at FROM workspace_ai_settings WHERE workspace_id=$1",
        [workspace.id],
      );
      const subscription = await activeWorkspaceSubscription(workspace.id);
      const entitlements = subscription?.entitlement_snapshot.entitlements ?? [];
      const comparisonEntitlement = entitlements.find(item => item.entitlement_key === "ai_price_comparison");
      const profiles = await db.query("SELECT profile_type FROM business_profiles WHERE workspace_id=$1 AND is_active=true ORDER BY profile_type",[workspace.id]);
      const planLimit = (key:string, fallback:number|null) => { const item=entitlements.find(entry=>entry.entitlement_key===key); return item?.enabled ? item.quantity_limit : fallback; };\n      return json(res, 200, { settings: result.rows[0] ?? { enabled:false,provider:"workers_ai",model:"@cf/meta/llama-3.3-70b-instruct-fp8-fast",system_prompt:"",fallback_behavior:"handoff",confidence_threshold:0.75,allowed_profile_types:[],allowed_topics:[],catalog_answers_enabled:true,price_comparison_enabled:false,out_of_scope_behavior:"handoff" }, plan:{aiEnabled:subscription?.entitlement_snapshot.features?.aiReplies===true,priceComparisonEnabled:!!comparisonEntitlement?.enabled,allowedProfiles:profiles.rows.map((row:any)=>row.profile_type),monthlyAiLimit:planLimit("ai_replies_monthly",0),dailyAiLimit:planLimit("ai_replies_daily",null),requestsPerMinute:planLimit("ai_requests_per_minute",3),maxInputCharacters:planLimit("ai_input_characters_max",2000),maxOutputCharacters:planLimit("ai_output_characters_max",1200)} });
    }
    if (req.method === "PUT" || req.method === "POST") {
      const body = bodyOf(req);
      const enabled = typeof body.enabled === "boolean" ? body.enabled : false;
      const provider = String(body.provider ?? "workers_ai");
      const model = String(body.model ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast").trim();
      const prompt = String(body.system_prompt ?? "").trim();
      const fallback = String(body.fallback_behavior ?? "handoff");
      const threshold = Number(body.confidence_threshold ?? 0.75);
      const allowedProfiles = Array.isArray(body.allowed_profile_types) ? body.allowed_profile_types.filter((value): value is string => typeof value === "string") : [];
      const allowedTopics = Array.isArray(body.allowed_topics) ? body.allowed_topics.filter((value): value is string => typeof value === "string").map(value => value.trim()).filter(Boolean) : [];
      const catalogAnswersEnabled = body.catalog_answers_enabled !== false;
      const priceComparisonEnabled = body.price_comparison_enabled === true;
      const outOfScopeBehavior = String(body.out_of_scope_behavior ?? "handoff");
      const subscription = await activeWorkspaceSubscription(workspace.id);
      const entitlements = subscription?.entitlement_snapshot.entitlements ?? [];
      const comparisonEntitlement = entitlements.find(item => item.entitlement_key === "ai_price_comparison");
      const profileResult = await db.query("SELECT profile_type FROM business_profiles WHERE workspace_id=$1 AND is_active=true",[workspace.id]);
      const activeProfiles = new Set(profileResult.rows.map((row:any) => String(row.profile_type)));
      if (!["workers_ai","openai_compatible"].includes(provider) || !model || model.length > 160 ||
          prompt.length > 12000 || !["handoff","rules_only","no_reply"].includes(fallback) ||
          allowedProfiles.length > 3 || new Set(allowedProfiles).size !== allowedProfiles.length || allowedProfiles.some(value => !activeProfiles.has(value)) ||
          allowedTopics.length > 30 || allowedTopics.some(value => value.length > 80) || !["handoff","no_reply"].includes(outOfScopeBehavior) ||
          !Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
        return json(res, 400, { error: "تنظیمات هوش مصنوعی معتبر نیستند." });
      }
      if (enabled && subscription?.entitlement_snapshot.features?.aiReplies !== true) return json(res, 403, { code:"ai_not_in_plan",error:"قابلیت پاسخ هوشمند در پلن فعال نیست." });
      if (priceComparisonEnabled && !comparisonEntitlement?.enabled) return json(res, 403, { code:"ai_price_comparison_not_in_plan",error:"مقایسه قیمت رقبا در پلن یا افزونه فعال شما نیست." });
      if (enabled && allowedProfiles.length === 0) return json(res, 400, { code:"ai_scope_required",error:"برای فعال‌سازی، دست‌کم یک نوع کسب‌وکار مجاز انتخاب کنید." });
      // Provider credentials are intentionally not accepted or stored through this API.
      const result = await db.query(
        `INSERT INTO workspace_ai_settings(workspace_id,enabled,provider,model,system_prompt,fallback_behavior,confidence_threshold,allowed_profile_types,allowed_topics,catalog_answers_enabled,price_comparison_enabled,out_of_scope_behavior,updated_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT(workspace_id) DO UPDATE SET enabled=EXCLUDED.enabled,provider=EXCLUDED.provider,model=EXCLUDED.model,
           system_prompt=EXCLUDED.system_prompt,fallback_behavior=EXCLUDED.fallback_behavior,
           confidence_threshold=EXCLUDED.confidence_threshold,allowed_profile_types=EXCLUDED.allowed_profile_types,
           allowed_topics=EXCLUDED.allowed_topics,catalog_answers_enabled=EXCLUDED.catalog_answers_enabled,
           price_comparison_enabled=EXCLUDED.price_comparison_enabled,out_of_scope_behavior=EXCLUDED.out_of_scope_behavior,
           updated_by=EXCLUDED.updated_by,updated_at=now()
         RETURNING enabled,provider,model,system_prompt,fallback_behavior,confidence_threshold,allowed_profile_types,allowed_topics,catalog_answers_enabled,price_comparison_enabled,out_of_scope_behavior,updated_at`,
        [workspace.id,enabled,provider,model,prompt,fallback,threshold,allowedProfiles,allowedTopics,catalogAnswersEnabled,priceComparisonEnabled,outOfScopeBehavior,user.id],
      );
      return json(res, 200, { settings: result.rows[0] });
    }
    return json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error("workspace_ai_api_error", error);
    return json(res, 500, { error: "عملیات تنظیمات هوش مصنوعی ناموفق بود." });
  }
}
