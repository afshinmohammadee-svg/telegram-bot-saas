import { Pool } from "pg";
import { createAuth } from "../src/lib/auth-core";

interface Env {
  HYPERDRIVE: { connectionString: string };
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  APP_URL: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}
type Runtime = typeof globalThis & { __telegramPool?: Pool; __telegramAuth?: ReturnType<typeof createAuth> };

const templates = new Set(["insurance", "realestate", "beauty", "shop", "clinic", "education", "restaurant", "general"]);

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function getRuntime(env: Env) {
  const runtime = globalThis as Runtime;
  if (!runtime.__telegramPool) {
    runtime.__telegramPool = new Pool({
      connectionString: env.HYPERDRIVE.connectionString,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  if (!runtime.__telegramAuth) {
    const baseURL = env.BETTER_AUTH_URL || env.APP_URL;
    runtime.__telegramAuth = createAuth({
      pool: runtime.__telegramPool,
      secret: env.BETTER_AUTH_SECRET,
      baseURL,
      trustedOrigins: [env.APP_URL, baseURL].filter(Boolean),
    });
  }
  return { pool: runtime.__telegramPool, auth: runtime.__telegramAuth };
}

async function accountApi(request: Request, auth: ReturnType<typeof createAuth>, pool: Pool) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401);
  const userId = session.user.id;
  if (request.method === "POST") {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const user = await client.query('SELECT id,name,email,role FROM public."user" WHERE id=$1', [userId]);
      if (!user.rowCount) throw new Error("Account not found");
      let workspace = await client.query("SELECT id FROM public.workspaces WHERE owner_user_id=$1 ORDER BY created_at LIMIT 1 FOR UPDATE", [userId]);
      if (!workspace.rowCount) workspace = await client.query("INSERT INTO public.workspaces(owner_user_id,name,slug) VALUES($1,$2,'ws-'||substr(md5($1),1,20)) RETURNING id", [userId, (user.rows[0].name || "فضای کاری").slice(0,160)]);
      const workspaceId = workspace.rows[0].id as string;
      let subscription = await client.query("SELECT status,current_period_ends_at FROM public.workspace_subscriptions WHERE workspace_id=$1 AND status IN ('trialing','active','pending','past_due','suspended') ORDER BY created_at DESC LIMIT 1", [workspaceId]);
      if (!subscription.rowCount) {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId));
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
        const plan = await client.query("SELECT id,features,max_bots,max_menus,max_visitors FROM public.license_plans WHERE code='trial-3d' AND is_active=true LIMIT 1");
        if (!plan.rowCount) throw new Error("پلن آزمایشی فعال نیست.");
        const entitlement = JSON.stringify({planCode:"trial-3d",planName:"آزمایشی سه‌روزه",...plan.rows[0].features,limits:{maxBots:plan.rows[0].max_bots,maxMenus:plan.rows[0].max_menus,maxVisitors:plan.rows[0].max_visitors}});
        let claim = await client.query("INSERT INTO public.trial_claims(owner_eligibility_hash,workspace_id,owner_user_id,profile_types,status,ends_at,entitlement_snapshot) VALUES($1,$2,$3,ARRAY['insurance','services','products']::text[],'active',now()+interval '3 days',$4::jsonb) ON CONFLICT(owner_eligibility_hash) DO NOTHING RETURNING id,ends_at", [hash,workspaceId,userId,entitlement]);
        const isNewClaim = Boolean(claim.rowCount);
        if (!claim.rowCount) claim = await client.query("SELECT id,ends_at FROM public.trial_claims WHERE owner_eligibility_hash=$1", [hash]);
        const claimId = claim.rows[0].id as string;
        const endsAt = claim.rows[0].ends_at;
        const status = new Date(endsAt).getTime() > Date.now() ? "trialing" : "expired";
        await client.query("INSERT INTO public.workspace_subscriptions(workspace_id,plan_id,status,billing_interval,currency_code,amount_minor,entitlement_snapshot,starts_at,current_period_starts_at,current_period_ends_at,trial_claim_id,created_by) VALUES($1,$2,$3,'trial','IRR',0,$4::jsonb,now(),now(),$5,$6,$7)", [workspaceId,plan.rows[0].id,status,entitlement,endsAt,claimId,userId]);
        if (isNewClaim) await client.query("INSERT INTO public.trial_events(trial_claim_id,event_type,actor_user_id,metadata) VALUES($1,'started',$2,$3::jsonb)", [claimId,userId,JSON.stringify({source:"public_signup",planCode:"trial-3d"})]);
        await client.query("INSERT INTO public.subscriptions(user_id,starts_at,expires_at,created_by,workspace_id) VALUES($1,now(),$2,$1,$3) ON CONFLICT(user_id) DO NOTHING", [userId,endsAt,workspaceId]);
      }
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); console.error("Account bootstrap failed",error); return json({error:"ساخت حساب انجام شد، اما فعال‌سازی پلن کامل نشد. دوباره تلاش کن."},500); }
    finally { client.release(); }
  }
  const result = await pool.query('SELECT id,name,email,role FROM public."user" WHERE id=$1', [userId]);
  if (!result.rowCount) return json({error:"حساب پیدا نشد."},404);
  const sub = await pool.query("SELECT s.status,s.current_period_ends_at,p.name AS plan_name,GREATEST(0,CEIL(EXTRACT(EPOCH FROM (s.current_period_ends_at-now()))/86400))::int AS days_remaining FROM public.workspace_subscriptions s JOIN public.workspaces w ON w.id=s.workspace_id JOIN public.license_plans p ON p.id=s.plan_id WHERE w.owner_user_id=$1 ORDER BY s.created_at DESC LIMIT 1", [userId]);
  return json({user:result.rows[0],role:result.rows[0].role,subscription:sub.rows[0]||null});
}
async function overviewApi(request: Request, auth: ReturnType<typeof createAuth>, pool: Pool) {
  const session = await auth.api.getSession({ headers: request.headers });
  const userId = session?.user?.id;
  if (!userId) return json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401);
  const [counts, conversations, customers, requests] = await Promise.all([
    pool.query("SELECT count(DISTINCT c.id)::int AS conversations, count(DISTINCT v.id)::int AS customers, count(DISTINCT m.id)::int AS messages, count(DISTINCT c.id) FILTER (WHERE c.status = 'open')::int AS open_conversations FROM public.bots b LEFT JOIN public.conversations c ON c.bot_id=b.id LEFT JOIN public.bot_visitors v ON v.bot_id=b.id LEFT JOIN public.messages m ON m.conversation_id=c.id WHERE b.owner_id=$1", [userId]),
    pool.query("SELECT c.id, COALESCE(NULLIF(trim(concat_ws(' ',v.first_name,v.last_name)),''),v.username,'مشتری تلگرام') AS customer,c.status,c.last_message_at,m.text_body AS last_message FROM public.conversations c JOIN public.bots b ON b.id=c.bot_id LEFT JOIN public.bot_visitors v ON v.id=c.visitor_id LEFT JOIN LATERAL (SELECT text_body FROM public.messages WHERE conversation_id=c.id ORDER BY created_at DESC LIMIT 1) m ON true WHERE b.owner_id=$1 ORDER BY c.last_message_at DESC NULLS LAST LIMIT 30", [userId]),
    pool.query("SELECT v.id,COALESCE(NULLIF(trim(concat_ws(' ',v.first_name,v.last_name)),''),v.username,'کاربر تلگرام') AS name,v.username,v.first_seen_at,v.last_seen_at,count(DISTINCT c.id)::int AS conversations FROM public.bot_visitors v JOIN public.bots b ON b.id=v.bot_id LEFT JOIN public.conversations c ON c.visitor_id=v.id WHERE b.owner_id=$1 GROUP BY v.id ORDER BY v.last_seen_at DESC LIMIT 50", [userId]),
    pool.query("SELECT cc.id,cc.handoff_reason,cc.handoff_requested_at,cc.last_message_at,COALESCE(c.display_name,'گفت‌وگوی ورودی') AS customer FROM public.channel_conversations cc JOIN public.workspaces ws ON ws.id=cc.workspace_id JOIN public.channel_contacts c ON c.id=cc.contact_id WHERE ws.owner_user_id=$1 AND cc.handoff_requested_at IS NOT NULL AND cc.status='pending' ORDER BY cc.handoff_requested_at DESC LIMIT 30", [userId]),
  ]);
  return json({ counts: counts.rows[0] || { conversations: 0, customers: 0, messages: 0, open_conversations: 0 }, conversations: conversations.rows, customers: customers.rows, requests: requests.rows });
}
async function subscriptionInfo(request: Request, auth: ReturnType<typeof createAuth>, pool: Pool) {
  const session = await auth.api.getSession({ headers: request.headers });
  const userId = session?.user?.id;
  if (!userId) return json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401);
  const result = await pool.query(
    `SELECT w.id AS workspace_id, w.name AS workspace_name, CASE WHEN s.current_period_ends_at <= now() THEN 'expired' ELSE s.status END AS subscription_status,
            s.current_period_starts_at AS starts_at, s.current_period_ends_at AS expires_at,
            p.code AS plan_code, p.name AS plan_name, p.max_bots, p.max_menus, p.max_visitors, p.features,
            GREATEST(0, CEIL(EXTRACT(EPOCH FROM (s.current_period_ends_at - now())) / 86400))::int AS days_remaining
       FROM public.workspaces w JOIN public.workspace_subscriptions s ON s.workspace_id = w.id
       JOIN public.license_plans p ON p.id = s.plan_id
      WHERE w.owner_user_id = $1 AND s.status IN ('trialing','active','past_due','suspended')
      ORDER BY s.created_at DESC LIMIT 1`, [userId]);
  if (result.rowCount) return json({ subscription: result.rows[0] });
  const legacy = await pool.query(
    `SELECT starts_at, expires_at, GREATEST(0, CEIL(EXTRACT(EPOCH FROM (expires_at - now())) / 86400))::int AS days_remaining
       FROM public.subscriptions WHERE user_id = $1`, [userId]);
  return json({ subscription: legacy.rowCount ? { ...legacy.rows[0], plan_code: "trial-3d", plan_name: "آزمایشی سه‌روزه",
    subscription_status: new Date(legacy.rows[0].expires_at).getTime() > Date.now() ? "trialing" : "expired" } : null });
}

async function adminStats(request: Request, auth: ReturnType<typeof createAuth>, pool: Pool) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401);
  if ((session.user as { role?: string }).role !== "super_admin") return json({ error: "دسترسی به این بخش مجاز نیست." }, 403);
  const [users, bots, trials] = await Promise.all([
    pool.query("SELECT count(*)::int AS total FROM public.user"),
    pool.query("SELECT count(*)::int AS total FROM public.bots"),
    pool.query("SELECT count(*)::int AS total FROM public.workspace_subscriptions WHERE status = 'trialing' AND current_period_ends_at > now()"),
  ]);
  return json({ users: users.rows[0]?.total ?? 0, bots: bots.rows[0]?.total ?? 0, activeTrials: trials.rows[0]?.total ?? 0 });
}


async function requireSuperAdmin(request: Request, pool: Pool) {
  const session = await getRuntimeSession(request);
  if (!session?.user?.id) return { response: json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401) };
  const result = await pool.query('SELECT role FROM public."user" WHERE id=$1', [session.user.id]);
  if (result.rows[0]?.role !== "super_admin") return { response: json({ error: "دسترسی به این بخش مجاز نیست." }, 403) };
  return { userId: session.user.id };
}
async function getRuntimeSession(request: Request) {
  const url = new URL(request.url);
  const marker = (globalThis as Runtime).__telegramAuth;
  if (!marker) return null;
  return marker.api.getSession({ headers: request.headers });
}
async function adminUsersApi(request: Request, auth: ReturnType<typeof createAuth>, pool: Pool) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401);
  const role = await pool.query('SELECT role FROM public."user" WHERE id=$1', [session.user.id]);
  if (role.rows[0]?.role !== "super_admin") return json({ error: "دسترسی به این بخش مجاز نیست." }, 403);
  const result = await pool.query(`
    SELECT u.id,u.name,u.email,u.role,u.banned,u.created_at,
      ws.id AS workspace_id, COALESCE(b.bot_count,0)::int AS bot_count,
      sub.plan_id,sub.plan_code,sub.plan_name,sub.subscription_status,
      sub.expires_at,sub.days_remaining
    FROM public."user" u
    LEFT JOIN LATERAL (SELECT id FROM public.workspaces WHERE owner_user_id=u.id ORDER BY created_at LIMIT 1) ws ON true
    LEFT JOIN LATERAL (SELECT count(*)::int AS bot_count FROM public.bots WHERE owner_id=u.id) b ON true
    LEFT JOIN LATERAL (
      SELECT s.plan_id,p.code AS plan_code,p.name AS plan_name,
        CASE WHEN s.current_period_ends_at <= now() THEN 'expired' ELSE s.status END AS subscription_status,
        s.current_period_ends_at AS expires_at,
        GREATEST(0,CEIL(EXTRACT(EPOCH FROM (s.current_period_ends_at-now()))/86400))::int AS days_remaining
      FROM public.workspace_subscriptions s JOIN public.workspaces w ON w.id=s.workspace_id
      JOIN public.license_plans p ON p.id=s.plan_id
      WHERE w.owner_user_id=u.id
      ORDER BY s.created_at DESC LIMIT 1
    ) sub ON true
    ORDER BY u.created_at DESC LIMIT 500
  `);
  return json({ users: result.rows, total: result.rowCount });
}
async function adminPlansApi(request: Request, auth: ReturnType<typeof createAuth>, pool: Pool) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401);
  const role = await pool.query('SELECT role FROM public."user" WHERE id=$1', [session.user.id]);
  if (role.rows[0]?.role !== "super_admin") return json({ error: "دسترسی به این بخش مجاز نیست." }, 403);
  const plans = await pool.query(`
    SELECT p.id,p.code,p.name,p.description,p.duration_days,p.max_bots,p.max_menus,p.max_visitors,p.features,p.is_active,
      (SELECT json_agg(json_build_object('interval',pp.billing_interval,'currency',pp.currency_code,'amount',pp.amount_minor)
        ORDER BY pp.billing_interval) FROM public.plan_prices pp WHERE pp.plan_id=p.id AND pp.is_active=true
          AND pp.effective_from<=now() AND (pp.effective_until IS NULL OR pp.effective_until>now())) AS prices,
      (SELECT count(*)::int FROM public.workspace_subscriptions s WHERE s.plan_id=p.id AND s.status IN ('active','trialing','pending','past_due','suspended') AND (s.current_period_ends_at IS NULL OR s.current_period_ends_at>now())) AS subscribers
    FROM public.license_plans p ORDER BY p.duration_days,p.name
  `);
  return json({ plans: plans.rows });
}
async function adminAssignPlanApi(request: Request, auth: ReturnType<typeof createAuth>, pool: Pool) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401);
  const role = await pool.query('SELECT role FROM public."user" WHERE id=$1', [session.user.id]);
  if (role.rows[0]?.role !== "super_admin") return json({ error: "دسترسی به این بخش مجاز نیست." }, 403);
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return json({ error: "اطلاعات ارسالی معتبر نیست." }, 400); }
  const userId = typeof body.userId === "string" ? body.userId : "";
  const planId = typeof body.planId === "string" ? body.planId : "";
  if (!userId || !planId || userId === session.user.id) return json({ error: "کاربر یا پلن انتخاب‌شده معتبر نیست." }, 400);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const target = await client.query('SELECT id,name FROM public."user" WHERE id=$1 AND role=$2 FOR UPDATE', [userId,"user"]);
    if (!target.rowCount) throw new Error("کاربر پیدا نشد.");
    const plan = await client.query("SELECT id,code,name,duration_days,max_bots,max_menus,max_visitors,features FROM public.license_plans WHERE id=$1 AND is_active=true", [planId]);
    if (!plan.rowCount) throw new Error("پلن فعال پیدا نشد.");
    let ws = await client.query("SELECT id FROM public.workspaces WHERE owner_user_id=$1 ORDER BY created_at LIMIT 1 FOR UPDATE", [userId]);
    if (!ws.rowCount) ws = await client.query("INSERT INTO public.workspaces(owner_user_id,name,slug) VALUES($1,$2,'ws-'||substr(md5($1),1,20)) RETURNING id", [userId,(target.rows[0].name||"فضای کاری").slice(0,160)]);
    const workspaceId = ws.rows[0].id;
    await client.query("UPDATE public.workspace_subscriptions SET status='cancelled',updated_at=now() WHERE workspace_id=$1 AND status IN ('trialing','active','pending','past_due','suspended')", [workspaceId]);
    const p=plan.rows[0];
    const endDays = Math.max(1,Math.min(3650,Number(p.duration_days)||30));
    const entitlement=JSON.stringify({planCode:p.code,planName:p.name,...(p.features||{}),limits:{maxBots:p.max_bots,maxMenus:p.max_menus,maxVisitors:p.max_visitors}});
    await client.query(`INSERT INTO public.workspace_subscriptions(workspace_id,plan_id,status,billing_interval,currency_code,amount_minor,entitlement_snapshot,starts_at,current_period_starts_at,current_period_ends_at,created_by)
      VALUES($1,$2,'active','one_time','IRR',0,$3::jsonb,now(),now(),now()+($4::text||' days')::interval,$5)`,
      [workspaceId,planId,entitlement,endDays,session.user.id]);
    await client.query("INSERT INTO public.audit_logs(actor_user_id,target_user_id,action,metadata) VALUES($1,$2,'admin.subscription.assigned',$3::jsonb)", [session.user.id,userId,JSON.stringify({planCode:p.code,planName:p.name,durationDays:endDays})]);
    await client.query("COMMIT");
    return json({ success:true,message:"پلن کاربر با موفقیت به‌روزرسانی شد." });
  } catch(error) {
    await client.query("ROLLBACK");
    return json({ error:error instanceof Error?error.message:"تغییر پلن انجام نشد." },400);
  } finally { client.release(); }
}
async function adminPlanUpdateApi(request: Request, auth: ReturnType<typeof createAuth>, pool: Pool) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401);
  const role = await pool.query('SELECT role FROM public."user" WHERE id=$1', [session.user.id]);
  if (role.rows[0]?.role !== "super_admin") return json({ error: "دسترسی به این بخش مجاز نیست." }, 403);
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return json({ error: "اطلاعات ارسالی معتبر نیست." }, 400); }
  const id=typeof body.id==="string"?body.id:"";
  const active=body.isActive;
  if(!id||typeof active!=="boolean") return json({error:"اطلاعات پلن معتبر نیست."},400);
  const result=await pool.query("UPDATE public.license_plans SET is_active=$2,updated_at=now() WHERE id=$1 RETURNING id,is_active",[id,active]);
  if(!result.rowCount) return json({error:"پلن پیدا نشد."},404);
  await pool.query("INSERT INTO public.audit_logs(actor_user_id,action,metadata) VALUES($1,'admin.plan.toggled',$2::jsonb)",[session.user.id,JSON.stringify({planId:id,isActive:active})]);
  return json({success:true,isActive:result.rows[0].is_active});
}

async function botsApi(request: Request, auth: ReturnType<typeof createAuth>, pool: Pool) {
  if (!["GET", "POST", "PUT"].includes(request.method)) {
    return json({ error: "روش درخواست پشتیبانی نمی‌شود." }, 405);
  }
  const session = await auth.api.getSession({ headers: request.headers });
  const userId = session?.user?.id;
  if (!userId) return json({ error: "برای ادامه ابتدا وارد حساب شو." }, 401);
  const workspaceResult = await pool.query("INSERT INTO public.workspaces (owner_user_id, name, slug) VALUES ($1, $2, 'ws-' || substr(md5($1), 1, 20)) ON CONFLICT (slug) DO UPDATE SET owner_user_id = EXCLUDED.owner_user_id RETURNING id", [userId, session?.user?.name || "فضای کاری"]);
  const workspaceId = workspaceResult.rows[0].id as string;

  if (request.method === "GET") {
    const result = await pool.query(
      `SELECT id, display_name, template_key, business_name, config, status, created_at, updated_at
       FROM public.bots WHERE owner_id = $1 ORDER BY created_at DESC`,
      [userId],
    );
    return json({ bots: result.rows });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return json({ error: "اطلاعات ارسالی معتبر نیست." }, 400);
  }
  const templateKey = typeof body.templateKey === "string" ? body.templateKey : "";
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  const businessName = typeof body.businessName === "string" ? body.businessName.trim() : "";
  const website = typeof body.website === "string" ? body.website.trim() : "";
  if (!templates.has(templateKey)) return json({ error: "قالب انتخاب‌شده معتبر نیست." }, 400);
  if (!displayName || displayName.length > 80) return json({ error: "نام دستیار باید بین ۱ تا ۸۰ نویسه باشد." }, 400);
  if (businessName.length > 120) return json({ error: "نام کسب‌وکار بیش از حد طولانی است." }, 400);
  if (website.length > 300 || (website && !/^https?:\/\//i.test(website))) {
    return json({ error: "آدرس وب‌سایت باید با https:// یا http:// شروع شود." }, 400);
  }
  const capabilities = Array.isArray(body.capabilities)
    ? body.capabilities.filter((value): value is string => typeof value === "string").slice(0, 20)
    : [];
  const faqs = Array.isArray(body.faqs)
    ? body.faqs.filter((value): value is string => typeof value === "string").slice(0, 30)
    : [];
  const greeting = typeof body.greeting === "string" ? body.greeting.slice(0, 1000) : "";
  const values = [displayName, templateKey, businessName || null, JSON.stringify({ website, capabilities, faqs, greeting }), userId, workspaceId];

  if (request.method === "PUT") {
    const updated = await pool.query(
      `UPDATE public.bots
       SET display_name = $1, template_key = $2, business_name = $3, config = $4::jsonb, workspace_id = $6, updated_at = now()
       WHERE owner_id = $5
       RETURNING id, display_name, template_key, business_name, config, status, created_at, updated_at`,
      values,
    );
    if (!updated.rowCount) return json({ error: "هنوز رباتی برای ویرایش وجود ندارد." }, 404);
    return json({ bot: updated.rows[0] });
  }

  const plan = await pool.query("SELECT p.max_bots FROM public.workspace_subscriptions s JOIN public.license_plans p ON p.id=s.plan_id WHERE s.workspace_id=$1 AND s.status IN ('trialing','active') AND s.current_period_ends_at > now() ORDER BY s.created_at DESC LIMIT 1", [workspaceId]);
  if (!plan.rowCount) return json({ error: "اشتراک فعالی نداری؛ برای ساخت دستیار ابتدا پلن را فعال کن." }, 402);
  const botCount = await pool.query("SELECT count(*)::int AS total FROM public.bots WHERE workspace_id=$1", [workspaceId]);
  if (Number(botCount.rows[0]?.total || 0) >= Number(plan.rows[0].max_bots)) return json({ error: "سهمیه ساخت دستیار در پلن فعلی تکمیل شده است." }, 403);

  try {
    const result = await pool.query(
      `INSERT INTO public.bots (owner_id, workspace_id, display_name, template_key, business_name, config, status)
       VALUES ($5, $6, $1, $2, $3, $4::jsonb, 'pending')
       RETURNING id, display_name, template_key, business_name, config, status, created_at, updated_at`,
      values,
    );
    return json({ bot: result.rows[0] }, 201);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      return json({ error: "برای این حساب قبلاً یک ربات ساخته شده است." }, 409);
    }
    throw error;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/auth/")) {
        const { auth } = getRuntime(env);
        return auth.handler(request);
      }
      if (url.pathname === "/api/account" && request.method === "GET") {
        const { auth, pool } = getRuntime(env);
        return await accountApi(request, auth, pool);
      }
      if (url.pathname === "/api/account/bootstrap" && request.method === "POST") {
        const { auth, pool } = getRuntime(env);
        return await accountApi(request, auth, pool);
      }
      if (url.pathname === "/api/overview" && request.method === "GET") {
        const { auth, pool } = getRuntime(env);
        return await overviewApi(request, auth, pool);
      }
      if (url.pathname === "/api/subscription" && request.method === "GET") {
        const { auth, pool } = getRuntime(env);
        return await subscriptionInfo(request, auth, pool);
      }

      if (url.pathname === "/api/admin/users" && request.method === "GET") {
        const { auth, pool } = getRuntime(env);
        return await adminUsersApi(request, auth, pool);
      }
      if (url.pathname === "/api/admin/plans" && request.method === "GET") {
        const { auth, pool } = getRuntime(env);
        return await adminPlansApi(request, auth, pool);
      }
      if (url.pathname === "/api/admin/subscriptions/assign" && request.method === "POST") {
        const { auth, pool } = getRuntime(env);
        return await adminAssignPlanApi(request, auth, pool);
      }
      if (url.pathname === "/api/admin/plans/toggle" && request.method === "POST") {
        const { auth, pool } = getRuntime(env);
        return await adminPlanUpdateApi(request, auth, pool);
      }

      if (url.pathname === "/api/admin/stats" && request.method === "GET") {
        const { auth, pool } = getRuntime(env);
        return await adminStats(request, auth, pool);
      }
      if (url.pathname === "/api/bots") {
        const { auth, pool } = getRuntime(env);
        return await botsApi(request, auth, pool);
      }
      return env.ASSETS.fetch(request);
    } catch (error) {
      console.error("worker request failed", error);
      if (url.pathname.startsWith("/api/")) {
        return json({ error: "سرویس موقتاً در دسترس نیست. کمی بعد دوباره تلاش کن." }, 500);
      }
      return new Response("Internal Server Error", { status: 500 });
    }
  },
};
