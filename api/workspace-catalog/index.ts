import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { bodyOf, db, json, requireUser } from "../_lib/server.js";
import { requireWorkspace } from "../_lib/workspace-context.js";

const canManage = (role: string) => role === "owner" || role === "admin";
const validUrl = (value: string | null) => value === null || (value.length <= 2048 && /^https?:\/\//i.test(value));

function parseItem(body: Record<string, unknown>) {
  const itemType = String(body.item_type ?? "product");
  const sku = typeof body.sku === "string" && body.sku.trim() ? body.sku.trim().slice(0,80) : null;
  const name = String(body.name ?? "").trim();
  const description = String(body.description ?? "").trim();
  const currency = String(body.currency ?? "IRR").trim().toUpperCase();
  const priceMinor = body.price_minor === null || body.price_minor === "" || body.price_minor === undefined
    ? null : Number(body.price_minor);
  const stock = body.stock_quantity === null || body.stock_quantity === "" || body.stock_quantity === undefined
    ? null : Number(body.stock_quantity);
  const availability = String(body.availability_status ?? "available");
  const publicUrl = typeof body.public_url === "string" && body.public_url.trim() ? body.public_url.trim() : null;
  const isActive = body.is_active !== false;
  const valid = ["product","service"].includes(itemType) && name.length >= 1 && name.length <= 180 &&
    description.length <= 8000 && /^[A-Z]{3}$/.test(currency) &&
    (priceMinor === null || (Number.isSafeInteger(priceMinor) && priceMinor >= 0)) &&
    (stock === null || (Number.isSafeInteger(stock) && stock >= 0)) &&
    ["available","unavailable","preorder","on_request"].includes(availability) &&
    validUrl(publicUrl);
  return { valid, itemType, sku, name, description, currency, priceMinor, stock, availability, publicUrl, isActive };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const workspace = await requireWorkspace(req, res, user.id);
    if (!workspace) return;
    if (!canManage(workspace.role)) return json(res,403,{error:"اجازه مدیریت کاتالوگ را ندارید."});

    if (req.method === "GET") {
      const result = await db.query(
        "SELECT id,item_type,sku,name,description,price_minor,currency,stock_quantity,availability_status,public_url,is_active,created_at,updated_at FROM workspace_catalog_items WHERE workspace_id=$1 ORDER BY is_active DESC,updated_at DESC LIMIT 500",
        [workspace.id],
      );
      return json(res,200,{items:result.rows});
    }

    if (req.method === "POST") {
      const item = parseItem(bodyOf(req));
      if (!item.valid) return json(res,400,{error:"اطلاعات محصول یا خدمت معتبر نیست."});
      const result = await db.query(
        `INSERT INTO workspace_catalog_items(workspace_id,item_type,sku,name,description,price_minor,currency,stock_quantity,availability_status,public_url,is_active,created_by,updated_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)
         RETURNING id,item_type,sku,name,description,price_minor,currency,stock_quantity,availability_status,public_url,is_active,created_at,updated_at`,
        [workspace.id,item.itemType,item.sku,item.name,item.description,item.priceMinor,item.currency,item.stock,item.availability,item.publicUrl,item.isActive,user.id],
      );
      return json(res,201,{item:result.rows[0]});
    }

    const rawId = req.query.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!id) return json(res,400,{error:"شناسه رکورد الزامی است."});

    if (req.method === "PATCH") {
      const body = bodyOf(req);
      const current = await db.query("SELECT * FROM workspace_catalog_items WHERE id=$1 AND workspace_id=$2",[id,workspace.id]);
      if (!current.rowCount) return json(res,404,{error:"رکورد کاتالوگ پیدا نشد."});
      const merged = parseItem({...current.rows[0],...body});
      if (!merged.valid) return json(res,400,{error:"اطلاعات محصول یا خدمت معتبر نیست."});
      const result = await db.query(
        `UPDATE workspace_catalog_items SET item_type=$3,sku=$4,name=$5,description=$6,price_minor=$7,currency=$8,stock_quantity=$9,availability_status=$10,public_url=$11,is_active=$12,updated_by=$13,updated_at=now()
         WHERE id=$1 AND workspace_id=$2
         RETURNING id,item_type,sku,name,description,price_minor,currency,stock_quantity,availability_status,public_url,is_active,created_at,updated_at`,
        [id,workspace.id,merged.itemType,merged.sku,merged.name,merged.description,merged.priceMinor,merged.currency,merged.stock,merged.availability,merged.publicUrl,merged.isActive,user.id],
      );
      return json(res,200,{item:result.rows[0]});
    }

    if (req.method === "DELETE") {
      const result = await db.query(
        "UPDATE workspace_catalog_items SET is_active=false,updated_by=$3,updated_at=now() WHERE id=$1 AND workspace_id=$2 RETURNING id",
        [id,workspace.id,user.id],
      );
      return result.rowCount ? json(res,200,{success:true,archived:true}) : json(res,404,{error:"رکورد کاتالوگ پیدا نشد."});
    }
    return json(res,405,{error:"Method not allowed"});
  } catch (error) {
    console.error("workspace_catalog_api_error",error);
    return json(res,500,{error:"عملیات کاتالوگ ناموفق بود."});
  }
}
