import { Client } from "pg";
import { createAuth } from "../../src/lib/auth.js";
import { withCloudflareRuntime } from "./cloudflare-context.js";

type Bindings = Record<string, unknown> & {
  HYPERDRIVE?: { connectionString: string };
  AI?: { run(model:string,input:Record<string,unknown>):Promise<unknown> };
};
type LegacyHandler = (req: any, res: any) => unknown;

function queryObject(url: URL) {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of url.searchParams) {
    const current = query[key];
    query[key] = current === undefined ? value : Array.isArray(current) ? [...current, value] : [current, value];
  }
  return query;
}

function legacyResponse() {
  let statusCode = 200;
  let body: BodyInit | null = null;
  let ended = false;
  const headers = new Headers();
  const response = {
    get statusCode() { return statusCode; },
    set statusCode(value: number) { statusCode = value; },
    get headersSent() { return ended; },
    get writableEnded() { return ended; },
    setHeader(name: string, value: string | number) { headers.set(name, String(value)); return response; },
    status(code: number) { statusCode = code; return response; },
    json(value: unknown) { headers.set("content-type", "application/json; charset=utf-8"); body = JSON.stringify(value); ended = true; return response; },
    send(value: BodyInit) { body = value; ended = true; return response; },
    end(value?: BodyInit | null) { if (value !== undefined) body = value; ended = true; return response; },
    toResponse() { return new Response(body, { status: statusCode, headers }); },
  };
  return response;
}

function runtimeVariables(bindings: Bindings, origin: string) {
  const variables: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(bindings)) {
    if (typeof value === "string") variables[key] = value;
  }
  variables.DATABASE_URL = bindings.HYPERDRIVE?.connectionString;
  variables.APP_URL = variables.APP_URL || origin;
  variables.BETTER_AUTH_URL = variables.BETTER_AUTH_URL || origin;
  variables.DEPLOY_ENV = variables.DEPLOY_ENV || "cloudflare-preview";
  variables.NODE_ENV = "production";
  return variables;
}

async function resolveHandler(path: string, query: Record<string, string | string[]>): Promise<LegacyHandler | null> {
  if (path === "/api/workspaces") return (await import("../workspaces/index.js")).default;
  if (path === "/api/workspace-catalog") return (await import("../workspace-catalog/index.js")).default;
  if (path === "/api/workspace-price-comparisons") return (await import("../workspace-price-comparisons/index.js")).default;
  if (path === "/api/workspace-ai" || path === "/api/workspace-ai/knowledge") {
    if (path.endsWith("/knowledge")) query.resource = "knowledge";
    return (await import("../workspace-ai/index.js")).default;
  }
  if (path === "/api/admin/management-bot") return (await import("../admin/management-bot.js")).default;
  if (path === "/api/admin/management-bots") return (await import("../admin/management-bots.js")).default;
  if (path === "/api/management/link-challenge") return (await import("../management/link-challenge.js")).default;
  if (path.startsWith("/api/management/webhook/")) return (await import("../management/webhook.js")).default;
  if (path === "/api/admin" || path === "/api/admin/users" || path === "/api/admin/licenses" || path === "/api/admin/license-plans" || path === "/api/admin/trials") {
    if (path.endsWith("/users")) query.resource = "users";
    if (path.endsWith("/licenses")) query.resource = "licenses";
    if (path.endsWith("/license-plans")) query.resource = "license-plans";
    if (path.endsWith("/trials")) query.resource = "trials";
    return (await import("../admin/index.js")).default;
  }
  if (path === "/api/bots" || path === "/api/bots/start-link" || path === "/api/bots/legacy" || /^\/api\/bots\/[^/]+$/.test(path)) {
    if (path === "/api/bots/legacy") query.resource = "legacy";
    if (path === "/api/bots/start-link") query.resource = "start-link";
    const detail = path.match(/^\/api\/bots\/([^/]+)$/);
    if (detail) { query.resource = "detail"; query.botId = decodeURIComponent(detail[1]); }
    return (await import("../bots/index.js")).default;
  }
  if (path === "/api/bot-menus") { query.resource = "menus"; return (await import("../bots/index.js")).default; }
  if (path === "/api/image-upload") return (await import("./image-upload.js")).default;
  if (path === "/api/bot-menu-appearance") { query.resource = "menu-appearance"; return (await import("../bots/index.js")).default; }
  if (path === "/api/conversations" || /^\/api\/conversations\/[^/]+\/messages$/.test(path)) {
    const messages = path.match(/^\/api\/conversations\/([^/]+)\/messages$/);
    if (messages) { query.resource = "messages"; query.conversationId = decodeURIComponent(messages[1]); }
    return (await import("../conversations/index.js")).default;
  }
  if (path === "/api/dashboard" || path === "/api/visitors") {
    if (path === "/api/visitors") query.resource = "visitors";
    return (await import("../dashboard.js")).default;
  }
  if (path === "/api/auto-replies") return (await import("../auto-replies.js")).default;
  if (path === "/api/telegram/webhook") return (await import("../telegram/webhook.js")).default;
  if (path === "/api/instagram/webhook") return (await import("../instagram/webhook.js")).default;
  if (path === "/api/channels/instagram") return (await import("../channels/instagram.js")).default;
  if (path === "/api/channel-conversations" || /^\/api\/channel-conversations\/[^/]+\/messages$/.test(path)) {
    const messages = path.match(/^\/api\/channel-conversations\/([^/]+)\/messages$/);
    if (messages) { query.resource = "messages"; query.conversationId = decodeURIComponent(messages[1]); }
    return (await import("../channel-conversations/index.js")).default;
  }
  if (path === "/api/telegram/management-webhook") return (await import("../telegram/management-webhook.js")).default;
  if (path === "/api/telegram/management-webhook-setup") return (await import("../telegram/management-webhook-setup.js")).default;
  if (path === "/api/telegram/link-challenge") return (await import("../telegram/link-challenge.js")).default;
  if (path === "/api/cron/license-reminders") return (await import("../cron/license-reminders.js")).default;
  return null;
}

export async function handleCloudflareApi(request: Request, bindings: Bindings): Promise<Response> {
  const url = new URL(request.url);
  const variables = runtimeVariables(bindings, url.origin);
  if (!variables.DATABASE_URL) return Response.json({ error: "Hyperdrive binding is not configured" }, { status: 503 });
  const databaseUrl = variables.DATABASE_URL;

  return withCloudflareRuntime({ databaseUrl, variables, ai: bindings.AI }, async () => {
    if (url.pathname === "/api/auth" || url.pathname.startsWith("/api/auth/")) {
      const { auth, pool } = createAuth(variables);
      try { return await auth.handler(request); }
      finally { await pool.end(); }
    }

    const query = queryObject(url);
    const handler = await resolveHandler(url.pathname, query);
    if (!handler) return Response.json({ error: "API route not found" }, { status: 404 });
    const client = new Client({ connectionString: databaseUrl });
    try {
      await client.connect();
      return await withCloudflareRuntime({ databaseUrl, variables, databaseClient: client, ai: bindings.AI }, async () => {
        const headers = Object.fromEntries(request.headers.entries());
        let body: unknown;
        let rawBody: string | undefined;
        if (request.method !== "GET" && request.method !== "HEAD") {
          const bytes = await request.arrayBuffer();
          if (bytes.byteLength > 2 * 1024 * 1024) {
            return Response.json({ error: "Request body too large" }, { status: 413 });
          }
          if (bytes.byteLength > 0) {
            const raw = new TextDecoder().decode(bytes);
            rawBody = raw;
            const contentType = request.headers.get("content-type") || "";
            if (contentType.includes("application/json")) {
              try { body = JSON.parse(raw); }
              catch { return Response.json({ error: "Invalid JSON body" }, { status: 400 }); }
            } else {
              body = raw;
            }
          }
        }
        const req = { method: request.method, url: request.url, headers, query, body, rawBody };
        const res = legacyResponse();
        try {
          await handler(req, res);
          return res.toResponse();
        } catch (error) {
          console.error("cloudflare_api_adapter_error", error instanceof Error ? error.message : "unknown error");
          return Response.json({ error: "Request failed" }, { status: 500 });
        }
      });
    } finally {
      await client.end().catch(() => undefined);
    }
  });
}
