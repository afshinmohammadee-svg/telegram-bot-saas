import { db } from "./server.js";

export type AiUsageReservation =
  | { allowed: true; monthlyLimit: number | null; monthlyUsed: number }
  | { allowed: false; reason: "subscription_inactive" | "ai_not_in_plan" | "monthly_quota_exhausted" };

type Entitlement = { entitlement_key: string; enabled: boolean; quantity_limit: number | string | null };

export async function reserveWorkspaceAiReply(input: {
  workspaceId: string;
  conversationId: string;
  channel: "telegram" | "instagram";
  inputCharacters: number;
}): Promise<AiUsageReservation> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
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
    const entitlement = snapshot.entitlements?.find((item) => item.entitlement_key === "ai_replies_monthly");
    if (snapshot.features?.aiReplies !== true || !entitlement?.enabled) {
      await client.query("ROLLBACK");
      return { allowed: false, reason: "ai_not_in_plan" };
    }

    const rawLimit = entitlement.quantity_limit;
    const monthlyLimit = rawLimit === null ? null : Number(rawLimit);
    if (monthlyLimit !== null && (!Number.isFinite(monthlyLimit) || monthlyLimit < 0)) {
      await client.query("ROLLBACK");
      return { allowed: false, reason: "ai_not_in_plan" };
    }

    const usage = await client.query(
      `SELECT COALESCE(SUM(model_requests),0)::bigint AS used
         FROM workspace_ai_usage_daily
        WHERE workspace_id=$1
          AND usage_date >= date_trunc('month', (now() AT TIME ZONE 'UTC'))::date
          AND usage_date <= (now() AT TIME ZONE 'UTC')::date`,
      [input.workspaceId],
    );
    const monthlyUsed = Number(usage.rows[0]?.used ?? 0);
    if (monthlyLimit !== null && monthlyUsed >= monthlyLimit) {
      await client.query(
        `INSERT INTO workspace_ai_usage_events(workspace_id,conversation_id,channel,event_type,reason_code)
         VALUES($1,$2,$3,'quota_blocked','monthly_quota_exhausted')`,
        [input.workspaceId,input.conversationId,input.channel],
      );
      await client.query("COMMIT");
      return { allowed: false, reason: "monthly_quota_exhausted" };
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
    return { allowed: true, monthlyLimit, monthlyUsed: monthlyUsed + 1 };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
