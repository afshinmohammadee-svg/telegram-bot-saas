import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { bodyOf, db, json, requireUser } from "../_lib/server.js";
import { requireWorkspace } from "../_lib/workspace-context.js";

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
        "SELECT enabled,provider,model,system_prompt,fallback_behavior,confidence_threshold,updated_at FROM workspace_ai_settings WHERE workspace_id=$1",
        [workspace.id],
      );
      return json(res, 200, { settings: result.rows[0] ?? { enabled:false,provider:"workers_ai",model:"@cf/meta/llama-3.3-70b-instruct-fp8-fast",system_prompt:"",fallback_behavior:"handoff",confidence_threshold:0.75 } });
    }
    if (req.method === "PUT" || req.method === "POST") {
      const body = bodyOf(req);
      const enabled = typeof body.enabled === "boolean" ? body.enabled : false;
      const provider = String(body.provider ?? "workers_ai");
      const model = String(body.model ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast").trim();
      const prompt = String(body.system_prompt ?? "").trim();
      const fallback = String(body.fallback_behavior ?? "handoff");
      const threshold = Number(body.confidence_threshold ?? 0.75);
      if (!["workers_ai","openai_compatible"].includes(provider) || !model || model.length > 160 ||
          prompt.length > 12000 || !["handoff","rules_only","no_reply"].includes(fallback) ||
          !Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
        return json(res, 400, { error: "تنظیمات هوش مصنوعی معتبر نیستند." });
      }
      // Provider credentials are intentionally not accepted or stored through this API.
      const result = await db.query(
        `INSERT INTO workspace_ai_settings(workspace_id,enabled,provider,model,system_prompt,fallback_behavior,confidence_threshold,updated_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT(workspace_id) DO UPDATE SET enabled=EXCLUDED.enabled,provider=EXCLUDED.provider,model=EXCLUDED.model,
           system_prompt=EXCLUDED.system_prompt,fallback_behavior=EXCLUDED.fallback_behavior,
           confidence_threshold=EXCLUDED.confidence_threshold,updated_by=EXCLUDED.updated_by,updated_at=now()
         RETURNING enabled,provider,model,system_prompt,fallback_behavior,confidence_threshold,updated_at`,
        [workspace.id,enabled,provider,model,prompt,fallback,threshold,user.id],
      );
      return json(res, 200, { settings: result.rows[0] });
    }
    return json(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error("workspace_ai_api_error", error);
    return json(res, 500, { error: "عملیات تنظیمات هوش مصنوعی ناموفق بود." });
  }
}
