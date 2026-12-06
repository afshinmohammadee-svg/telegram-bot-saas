import { db } from "./server.js";

export type AiUsageReservation =
  | { allowed: true; monthlyLimit: number | null; monthlyUsed: number; dailyLimit: number; dailyUsed: number; maxOutputCharacters: number }
  | { allowed: false; reason: "subscription_inactive" | "ai_not_in_plan" | "monthly_quota_exhausted" | "daily_quota_exhausted" | "rate_limit_exceeded" | "input_too_large" };

type Entitlement = { entitlement_key: string; enabled: boolean; quantity_limit: number | string | null };

function limitFor(entitlements: Entitlement[], key: string, fallback: number): number {
  const item = entitlements.find((entry) => entry.entitlement_key === key);
  if (!item?.enabled || item.quantity_limit === null) return fallback;
  const value = Number(item.quantity_limit);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

async function logBlocked(client: any, input: {workspaceId:string;conversationId:string;channel:"telegram"|"instagram"}, reason: string, eventType:"quota_blocked"|"feature_blocked"="quota_blocked") {
  await client.query(
    "INSERT INTO workspace_ai_usage_events(workspace_id,conversation_id,channel,event_type,reason_code) VALUES($1,$2,$3,$4,$5)",
    [input.workspaceId,input.conversationId,input.channel,eventType,reason],
  );
}

export async function reserveWorkspaceAiReply(input: {
  workspaceId: string;
  conversationId: string;
  channel: "telegram" | "instagram";
  inputCharacters: number;
}): Promise<AiUsageReservation> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    // Serializing reservations on the active subscription row prevents concurrent
    // webhook bursts from passing daily, monthly, or rolling-minute limits together.
    const subscription = await client.query(
      `SELECT id,entitlement_snapshot
         FROM workspace_subscriptions
        WHERE workspace_id=$1 AND status IN ('trialing','active')
          AND starts_at<=now() AND current_period_ends_at>now()
        ORDER BY created_at DESC LIMIT 1
        FOR UPDATE`,
      [input.workspaceId],
    );
    if (!subscription.rowCount) {
      await client.query("ROLLBACK");
      return { allowed: false, reason: "subscription_inactive" };
    }

    const snapshot = subscription.rows[0].entitlement_snapshot as {
      features?: Record<string, unknown>;
      entitlements?: Entitlement[];
    };
    const entitlements = snapshot.entitlements ?? [];
    const monthlyEntitlement = entitlements.find((item) => item.entitlement_key === "ai_replies_monthly");
    if (snapshot.features?.aiReplies !== true || !monthlyEntitlement?.enabled) {
      await client.query("ROLLBACK");
      return { allowed: false, reason: "ai_not_in_plan" };
    }

    const rawMonthlyLimit = monthlyEntitlement.quantity_limit;
    const monthlyLimit = rawMonthlyLimit === null ? null : Number(rawMonthlyLimit);
    if (monthlyLimit !== null && (!Number.isSafeInteger(monthlyLimit) || monthlyLimit < 0)) {
      await client.query("ROLLBACK");
      return { allowed: false, reason: "ai_not_in_plan" };
    }

    const dailyFallback = monthlyLimit === null ? 20 : Math.max(1,Math.ceil(monthlyLimit/30));
    const dailyLimit = limitFor(entitlements,"ai_replies_daily",dailyFallback);
    const perMinuteLimit = limitFor(entitlements,"ai_requests_per_minute",3);
    const maxInputCharacters = limitFor(entitlements,"ai_input_characters_max",2000);
    const maxOutputCharacters = limitFor(entitlements,"ai_output_characters_max",1200);

    if (!Number.isSafeInteger(input.inputCharacters) || input.inputCharacters < 0 || input.inputCharacters > maxInputCharacters) {
      await logBlocked(client,input,"input_too_large","feature_blocked");
      await client.query("COMMIT");
      return { allowed: false, reason: "input_too_large" };
    }

    const usage = await client.query(
      `SELECT
         COALESCE(SUM(model_requests),0)::bigint AS monthly_used,
         COALESCE(SUM(model_requests) FILTER (WHERE usage_date=(now() AT TIME ZONE 'UTC')::date),0)::bigint AS daily_used
       FROM workspace_ai_usage_daily
       WHERE workspace_id=$1
         AND usage_date >= date_trunc('month',(now() AT TIME ZONE 'UTC'))::date
         AND usage_date <= (now() AT TIME ZONE 'UTC')::date`,
      [input.workspaceId],
    );
    const monthlyUsed = Number(usage.rows[0]?.monthly_used ?? 0);
    const dailyUsed = Number(usage.rows[0]?.daily_used ?? 0);
    if (monthlyLimit !== null && monthlyUsed >= monthlyLimit) {
      await logBlocked(client,input,"monthly_quota_exhausted");
      await client.query("COMMIT");
      return { allowed: false, reason: "monthly_quota_exhausted" };
    }
    if (dailyUsed >= dailyLimit) {
      await logBlocked(client,input,"daily_quota_exhausted");
      await client.query("COMMIT");
      return { allowed: false, reason: "daily_quota_exhausted" };
    }

    const recent = await client.query(
      `SELECT count(*)::int AS used FROM workspace_ai_usage_events
        WHERE workspace_id=$1 AND event_type='model_request'
          AND created_at>now()-interval '1 minute'`,
      [input.workspaceId],
    );
    if (Number(recent.rows[0]?.used ?? 0) >= perMinuteLimit) {
      await logBlocked(client,input,"rate_limit_exceeded");
      await client.query("COMMIT");
      return { allowed: false, reason: "rate_limit_exceeded" };
    }

    await client.query(
      `INSERT INTO workspace_ai_usage_daily(workspace_id,usage_date,inbound_messages,model_requests,input_characters)
       VALUES($1,(now() AT TIME ZONE 'UTC')::date,1,1,$2)
       ON CONFLICT(workspace_id,usage_date) DO UPDATE
         SET inbound_messages=workspace_ai_usage_daily.inbound_messages+1,
             model_requests=workspace_ai_usage_daily.model_requests+1,
             input_characters=workspace_ai_usage_daily.input_characters+EXCLUDED.input_characters,
             updated_at=now()`,
      [input.workspaceId,input.inputCharacters],
    );
    await client.query(
      `INSERT INTO workspace_ai_usage_events(workspace_id,conversation_id,channel,event_type,input_characters)
       VALUES($1,$2,$3,'model_request',$4)`,
      [input.workspaceId,input.conversationId,input.channel,input.inputCharacters],
    );
    await client.query("COMMIT");
    return { allowed: true, monthlyLimit, monthlyUsed: monthlyUsed + 1, dailyLimit, dailyUsed: dailyUsed + 1, maxOutputCharacters };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}


export async function recordWorkspaceAiOutput(workspaceId:string, outputCharacters:number):Promise<void> {
  if (!Number.isSafeInteger(outputCharacters) || outputCharacters < 0) return;
  await db.query(
    "UPDATE workspace_ai_usage_daily SET output_characters=output_characters+$2,updated_at=now() WHERE workspace_id=$1 AND usage_date=(now() AT TIME ZONE 'UTC')::date",
    [workspaceId,outputCharacters],
  );
}
