import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { db, decryptToken, json, safeEqualHex, sha256 } from "../_lib/server.js";

type Platform = "telegram" | "bale" | "rubika";
const labels: Record<Platform,string> = { telegram: "تلگرام", bale: "بله", rubika: "روبیکا" };

async function callBot(platform: Platform, token: string, method: string, payload: Record<string, unknown> = {}) {
  const url = platform === "telegram"
    ? `https://api.telegram.org/bot${token}/${method}`
    : platform === "bale"
      ? `https://tapi.bale.ai/bot${token}/${method}`
      : `https://botapi.rubika.ir/v3/${token}/${method}`;
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  const data = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new Error(`Platform API error: ${response.status}`);
  if (platform === "rubika") {
    if (data.status !== "OK") throw new Error(String(data.status_det ?? data.status ?? "Rubika API error"));
    return data.data;
  }
  if (data.ok !== true) throw new Error(String(data.description ?? "Messaging API error"));
  return data.result;
}

async function send(platform: Platform, token: string, chatId: string, text: string, buttons: string[][] = []) {
  const rows = buttons.map((row) => row.map((label) => ({ text: label })));
  const payload: Record<string, unknown> = { chat_id: chatId, text };
  if (platform === "rubika") {
    if (buttons.length) {
      payload.chat_keypad_type = "New";
      payload.chat_keypad = {
        rows: buttons.map((row) => ({ buttons: row.map((label) => ({ id: label, type: "Simple", button_text: label })) })),
        resize_keyboard: true,
        one_time_keyboard: false,
      };
    }
  } else if (buttons.length) {
    payload.reply_markup = { keyboard: rows, resize_keyboard: true, is_persistent: true };
  }
  await callBot(platform, token, "sendMessage", payload);
}

function normalize(body: Record<string, unknown>) {
  const update = (body.update && typeof body.update === "object" ? body.update : body) as Record<string, unknown>;
  const message = (update.message ?? update.edited_message ?? update.new_message) as Record<string, unknown> | undefined;
  const inline = (body.inline_message ?? update.inline_message) as Record<string, unknown> | undefined;
  const from = message?.from as Record<string, unknown> | undefined;
  const chat = message?.chat as Record<string, unknown> | undefined;
  const aux = (message?.aux_data ?? inline?.aux_data) as Record<string, unknown> | undefined;
  const senderId = from?.id ?? message?.sender_id ?? inline?.sender_id;
  const chatId = chat?.id ?? message?.chat_id ?? inline?.chat_id;
  const text = message?.text ?? inline?.text ?? "";
  const updateId = update.update_id ?? message?.message_id ?? inline?.message_id;
  const chatType = chat?.type;
  return {
    senderId: senderId === undefined || senderId === null ? "" : String(senderId),
    chatId: chatId === undefined || chatId === null ? "" : String(chatId),
    text: typeof text === "string" ? text.trim() : "",
    updateKey: String(updateId ?? `${chatId ?? "unknown"}:${message?.time ?? Date.now()}`),
    isPrivate: chatType === undefined || chatType === "private",
    username: typeof from?.username === "string" ? from.username : null,
    displayName: [from?.first_name, from?.last_name].filter(Boolean).join(" ") || null,
    buttonId: typeof aux?.button_id === "string" ? aux.button_id : null,
  };
}

async function linkAccount(platform: Platform, senderId: string, chatId: string, text: string, username: string | null, displayName: string | null) {
  const match = text.match(/^\/?(?:link|start)\s+([A-Za-z0-9_-]{20,64})$/i);
  if (!match) return false;
  const challengeHash = sha256(match[1]);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const challenge = await client.query(
      `SELECT id,user_id FROM telegram_link_challenges
        WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now()
        FOR UPDATE`,
      [challengeHash],
    );
    if (!challenge.rowCount) {
      await client.query("ROLLBACK");
      return { linked: false, message: "کد اتصال نامعتبر یا منقضی شده است. از داخل پنل کد تازه بگیر." };
    }
    const userId = String(challenge.rows[0].user_id);
    const saved = await client.query(
      `INSERT INTO management_channel_accounts
        (platform,external_user_id,external_chat_id,user_id,username,display_name,linked_at,last_seen_at)
       VALUES($1,$2,$3,$4,$5,$6,now(),now())
       ON CONFLICT(platform,external_user_id) DO UPDATE SET
         external_chat_id=EXCLUDED.external_chat_id,
         username=EXCLUDED.username,display_name=EXCLUDED.display_name,last_seen_at=now()
       WHERE management_channel_accounts.user_id=EXCLUDED.user_id
       RETURNING user_id`,
      [platform,senderId,chatId,userId,username,displayName],
    );
    if (!saved.rowCount) {
      await client.query("ROLLBACK");
      return { linked: false, message: "این حساب پیام‌رسان قبلاً به حساب دیگری متصل شده است. برای بررسی با پشتیبانی تماس بگیر." };
    }
    await client.query("UPDATE telegram_link_challenges SET consumed_at=now() WHERE id=$1", [challenge.rows[0].id]);
    await client.query("COMMIT");
    return { linked: true, userId };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function workspaceFor(userId: string) {
  const result = await db.query(
    `SELECT w.id,w.name,w.timezone,wm.role
       FROM workspace_members wm JOIN workspaces w ON w.id=wm.workspace_id
      WHERE wm.user_id=$1 AND w.status='active' AND wm.role IN ('owner','admin','operator')
      ORDER BY CASE wm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,w.created_at
      LIMIT 1`,
    [userId],
  );
  return result.rows[0] ?? null;
}

function mainKeyboard() {
  return [["📦 سفارش‌های جدید", "📅 نوبت‌های در انتظار"], ["📊 گزارش امروز", "🔄 منوی اصلی"]];
}

async function handleText(platform: Platform, token: string, chatId: string, senderId: string, text: string, buttonId: string | null) {
  const input = buttonId || text;
  const account = await db.query(
    `SELECT user_id FROM management_channel_accounts
      WHERE platform=$1 AND external_user_id=$2`,
    [platform,senderId],
  );
  if (!account.rowCount) {
    await send(platform,token,chatId,"برای استفاده از امکانات مدیریتی، ابتدا حساب پنلت را متصل کن. از داخل پنل کد اتصال بگیر و اینجا بفرست:\n/link کد-اتصال");
    return;
  }
  if (input === "/start" || input === "🔄 منوی اصلی" || input === "منوی اصلی") {
    await send(platform,token,chatId,"به ربات مدیریت خوش آمدی. از منوی زیر بخش موردنظرت را انتخاب کن.",mainKeyboard());
    return;
  }
  await db.query(
    `UPDATE management_channel_accounts SET last_seen_at=now()
      WHERE platform=$1 AND external_user_id=$2`,
    [platform,senderId],
  );
  const workspace = await workspaceFor(String(account.rows[0].user_id));
  if (!workspace) {
    await send(platform,token,chatId,"برای حساب تو فضای کاری فعال یا دسترسی مدیریتی پیدا نشد. دسترسی مالک، مدیر یا اپراتور لازم است.");
    return;
  }

  if (/^(?:📦\s*)?سفارش‌های جدید$/i.test(input)) {
    const orders = await db.query(
      `SELECT order_number,customer_name,customer_phone,items,total_amount,currency,created_at
         FROM business_orders WHERE workspace_id=$1 AND status='new'
         ORDER BY created_at ASC LIMIT 8`,
      [workspace.id],
    );
    if (!orders.rowCount) {
      await send(platform,token,chatId,"سفارش جدیدی برای بررسی وجود ندارد.",mainKeyboard());
      return;
    }
    for (const order of orders.rows) {
      const itemNames = Array.isArray(order.items) ? order.items.map((item:Record<string,unknown>)=>String(item.name ?? item.title ?? "")).filter(Boolean).slice(0,4).join("، ") : "";
      const amount = Number(order.total_amount ?? 0).toLocaleString("fa-IR");
      const summary = `📦 سفارش #${order.order_number}\nمشتری: ${order.customer_name}\nتلفن: ${order.customer_phone || "ثبت نشده"}\nمبلغ: ${amount} ${order.currency}\n${itemNames ? "اقلام: "+itemNames : ""}`;
      await send(platform,token,chatId,summary,[[`تأیید سفارش #${order.order_number}`,`لغو سفارش #${order.order_number}`]]);
    }
    await send(platform,token,chatId,"برای تغییر وضعیت، دکمه مربوط به هر سفارش را بزن.",mainKeyboard());
    return;
  }

  if (/^(?:📅\s*)?نوبت‌های در انتظار$/i.test(input)) {
    const reservations = await db.query(
      `SELECT id,customer_name,customer_phone,service_name,starts_at,ends_at,notes
         FROM business_reservations WHERE workspace_id=$1 AND status='requested'
         ORDER BY starts_at ASC LIMIT 8`,
      [workspace.id],
    );
    if (!reservations.rowCount) {
      await send(platform,token,chatId,"نوبت در انتظار تأیید وجود ندارد.",mainKeyboard());
      return;
    }
    for (const item of reservations.rows) {
      const when = new Intl.DateTimeFormat("fa-IR",{dateStyle:"medium",timeStyle:"short",timeZone:workspace.timezone || "Asia/Tehran"}).format(new Date(item.starts_at));
      const shortId = String(item.id).slice(0,8);
      await send(platform,token,chatId,`📅 نوبت #${shortId}\nمشتری: ${item.customer_name}\nخدمت: ${item.service_name}\nزمان: ${when}\nتلفن: ${item.customer_phone || "ثبت نشده"}`,[[`تأیید نوبت #${shortId}`,`لغو نوبت #${shortId}`]]);
    }
    await send(platform,token,chatId,"برای تأیید یا لغو هر نوبت، دکمه مربوط به آن را بزن.",mainKeyboard());
    return;
  }

  const orderAction = input.match(/^(تأیید|تایید|لغو) سفارش #(.+)$/);
  if (orderAction) {
    const status = orderAction[1] === "لغو" ? "cancelled" : "confirmed";
    const result = await db.query(
      `UPDATE business_orders SET status=$3,updated_at=now()
        WHERE workspace_id=$1 AND order_number=$2 AND status='new'
        RETURNING order_number`,
      [workspace.id,orderAction[2].trim(),status],
    );
    await send(platform,token,chatId,result.rowCount
      ? `وضعیت سفارش #${result.rows[0].order_number} به «${status==="confirmed"?"تأیید شد":"لغو شد"}» تغییر کرد.`
      : "این سفارش پیدا نشد یا قبلاً تعیین تکلیف شده است.",mainKeyboard());
    return;
  }

  const reservationAction = input.match(/^(تأیید|تایید|لغو) نوبت #([a-f0-9-]{4,36})$/i);
  if (reservationAction) {
    const status = reservationAction[1] === "لغو" ? "cancelled" : "confirmed";
    const prefix = reservationAction[2].toLowerCase();
    const result = await db.query(
      `UPDATE business_reservations SET status=$3,updated_at=now()
        WHERE workspace_id=$1 AND id=(
          SELECT id FROM business_reservations
           WHERE workspace_id=$1 AND id::text LIKE $2 || '%' AND status='requested'
           ORDER BY starts_at ASC LIMIT 1
        )
        RETURNING id`,
      [workspace.id,prefix,status],
    );
    await send(platform,token,chatId,result.rowCount
      ? `وضعیت نوبت #${prefix} به «${status==="confirmed"?"تأیید شد":"لغو شد"}» تغییر کرد.`
      : "این نوبت پیدا نشد یا قبلاً تعیین تکلیف شده است.",mainKeyboard());
    return;
  }

  if (input === "📊 گزارش امروز" || input === "گزارش امروز") {
    const [orders,reservations] = await Promise.all([
      db.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE status='new')::int AS pending,count(*) FILTER(WHERE status='confirmed')::int AS confirmed FROM business_orders WHERE workspace_id=$1
             AND created_at >= (date_trunc('day',now() AT TIME ZONE $2) AT TIME ZONE $2)
             AND created_at < ((date_trunc('day',now() AT TIME ZONE $2)+interval '1 day') AT TIME ZONE $2)`,[workspace.id,workspace.timezone || "Asia/Tehran"]),
      db.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE status='requested')::int AS pending,count(*) FILTER(WHERE status='confirmed')::int AS confirmed FROM business_reservations WHERE workspace_id=$1
             AND starts_at >= (date_trunc('day',now() AT TIME ZONE $2) AT TIME ZONE $2)
             AND starts_at < ((date_trunc('day',now() AT TIME ZONE $2)+interval '1 day') AT TIME ZONE $2)`,[workspace.id,workspace.timezone || "Asia/Tehran"]),
    ]);
    const o=orders.rows[0], r=reservations.rows[0];
    await send(platform,token,chatId,`📊 گزارش امروز | ${workspace.name}\n\nسفارش‌ها: ${o.total}\nدر انتظار: ${o.pending}\nتأییدشده: ${o.confirmed}\n\nنوبت‌ها: ${r.total}\nدر انتظار: ${r.pending}\nتأییدشده: ${r.confirmed}`,mainKeyboard());
    return;
  }

  await send(platform,token,chatId,"گزینه را از منو انتخاب کن یا برای مشاهده امکانات، «منوی اصلی» را بزن.",mainKeyboard());
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return json(res,405,{error:"Method not allowed"});
  const pathname = new URL(req.url ?? "/", "https://worker.local").pathname;
  const parts = pathname.split("/").filter(Boolean);
  const platform = parts[3] as Platform;
  const suppliedSecret = parts[4] ?? "";
  if (!["telegram","bale","rubika"].includes(platform) || !suppliedSecret) return json(res,404,{error:"Not found"});
  let claimedKey = "";
  try {
    const integration = await db.query(
      "SELECT encrypted_token,webhook_secret_hash FROM central_bot_integrations WHERE platform=$1 AND status IN ('active','connected')",
      [platform],
    );
    if (!integration.rowCount || !safeEqualHex(sha256(suppliedSecret),String(integration.rows[0].webhook_secret_hash))) {
      return json(res,401,{error:"Unauthorized webhook"});
    }
    if (platform === "telegram") {
      const headerSecret = req.headers["x-telegram-bot-api-secret-token"];
      if (typeof headerSecret !== "string" || !safeEqualHex(sha256(headerSecret),sha256(suppliedSecret))) {
        return json(res,401,{error:"Unauthorized webhook"});
      }
    }
    const token = decryptToken(String(integration.rows[0].encrypted_token));
    const body = req.body && typeof req.body === "object" ? req.body as Record<string,unknown> : {};
    const event = normalize(body);
    if (!event.senderId || !event.chatId || !event.isPrivate) return json(res,200,{ok:true});
    if (platform === "rubika") {
      const chatResult = await callBot(platform,token,"getChat",{chat_id:event.chatId}) as Record<string,unknown>;
      const chat = chatResult.chat && typeof chatResult.chat === "object" ? chatResult.chat as Record<string,unknown> : chatResult;
      if (chat.chat_type !== "User") return json(res,200,{ok:true});
    }
    claimedKey = event.updateKey;
    const claim = await db.query(
      "INSERT INTO management_channel_updates(platform,update_key) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING update_key",
      [platform,claimedKey],
    );
    if (!claim.rowCount) return json(res,200,{ok:true,duplicate:true});
    if (/^\/?(?:link|start)\s+[A-Za-z0-9_-]{20,64}$/i.test(event.text)) {
      const result = await linkAccount(platform,event.senderId,event.chatId,event.text,event.username,event.displayName);
      if (result === false) return json(res,200,{ok:true});
      const linkMessage = result.linked
        ? `حساب کاربری با موفقیت به ربات ${labels[platform]} متصل شد.\nاکنون می‌توانی سفارش‌ها و نوبت‌ها را مدیریت کنی.`
        : String(result.message ?? "کد اتصال نامعتبر است.");
      await send(platform,token,event.chatId,linkMessage,result.linked ? mainKeyboard() : []);
    } else {
      await handleText(platform,token,event.chatId,event.senderId,event.text,event.buttonId);
    }
    return json(res,200,{ok:true});
  } catch (error) {
    if (claimedKey) await db.query("DELETE FROM management_channel_updates WHERE platform=$1 AND update_key=$2",[platform,claimedKey]).catch(()=>undefined);
    console.error("central_management_webhook_error",error);
    return json(res,500,{error:"Webhook processing failed"});
  }
}
