import type { ApiRequest, ApiResponse } from "./server.js";
import { db, json } from "./server.js";

export type WorkspaceContext = {
  id: string;
  name: string;
  role: string;
};

/**
 * Resolve a workspace only through an active membership.
 * A missing header is accepted only when the user has exactly one active
 * workspace, keeping single-workspace clients backwards compatible while
 * refusing ambiguous multi-tenant requests.
 */
export async function requireWorkspace(
  req: ApiRequest,
  res: ApiResponse,
  userId: string,
): Promise<WorkspaceContext | null> {
  const rawHeader = req.headers["x-workspace-id"];
  const requestedId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const memberships = await db.query(
    `SELECT w.id,w.name,wm.role
       FROM workspace_members wm
       JOIN workspaces w ON w.id=wm.workspace_id
      WHERE wm.user_id=$1 AND w.status='active'
      ORDER BY w.created_at DESC`,
    [userId],
  );

  if (!memberships.rowCount) {
    json(res, 409, { code: "workspace_required", error: "ابتدا فضای کاری خود را ایجاد و آزمایش رایگان را فعال کنید." });
    return null;
  }

  if (!requestedId && memberships.rowCount > 1) {
    json(res, 409, { code: "workspace_selection_required", error: "برای ادامه یک فضای کاری انتخاب کنید." });
    return null;
  }

  const workspace = requestedId
    ? memberships.rows.find((item: { id: string }) => item.id === requestedId)
    : memberships.rows[0];

  if (!workspace) {
    json(res, 403, { code: "workspace_access_denied", error: "به این فضای کاری دسترسی ندارید." });
    return null;
  }

  return workspace as WorkspaceContext;
}

export function requestedBotId(req: ApiRequest): string | undefined {
  const rawHeader = req.headers["x-bot-id"];
  const botId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  return typeof botId === "string" && /^[0-9a-f-]{36}$/i.test(botId.trim()) ? botId.trim() : undefined;
}

export async function ownedWorkspaceBot(userId: string, workspaceId: string, botId?: string) {
  const result = await db.query(
    `SELECT b.*,s.encrypted_token
       FROM bots b
       LEFT JOIN bot_secrets s ON s.bot_id=b.id
       JOIN workspace_members wm ON wm.workspace_id=b.workspace_id AND wm.user_id=$1
      WHERE b.workspace_id=$2 ${botId ? "AND b.id=$3" : ""}
      ORDER BY b.created_at DESC LIMIT 1`,
    botId ? [userId, workspaceId, botId] : [userId, workspaceId],
  );
  return result.rows[0] ?? null;
}

export type WorkspaceSubscription = {
  id: string;
  status: string;
  current_period_ends_at: string;
  entitlement_snapshot: {
    planCode?: string;
    features?: Record<string, boolean>;
    limits?: { maxBots?: number; maxMenus?: number; maxVisitors?: number | null };
    entitlements?: Array<{ entitlement_key: string; quantity_limit: number | null; enabled: boolean; configuration?: Record<string, unknown> }>;
  };
};

export async function activeWorkspaceSubscription(workspaceId: string): Promise<WorkspaceSubscription | null> {
  const result = await db.query(
    `SELECT id,status,current_period_ends_at,entitlement_snapshot
       FROM workspace_subscriptions
      WHERE workspace_id=$1
        AND status IN ('trialing','active')
        AND starts_at<=now()
        AND current_period_ends_at>now()
      ORDER BY created_at DESC LIMIT 1`,
    [workspaceId],
  );
  return (result.rows[0] as WorkspaceSubscription | undefined) ?? null;
}
