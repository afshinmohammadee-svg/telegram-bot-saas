import { Client } from "pg";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  HYPERDRIVE?: { connectionString: string };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

async function databaseHealth(env: Env): Promise<Response> {
  if (!env.HYPERDRIVE?.connectionString) {
    return json({ ok: false, database: "neon", error: "Hyperdrive binding is not configured" }, 503);
  }

  const client = new Client({ connectionString: env.HYPERDRIVE.connectionString });
  try {
    await client.connect();
    const result = await client.query("SELECT 1 AS connected, current_database() AS database");
    return json({ ok: true, database: "neon", connected: result.rows[0]?.connected === 1 });
  } catch {
    // Never return connection details or credentials to callers.
    return json({ ok: false, database: "neon", error: "Database connection failed" }, 502);
  } finally {
    await client.end().catch(() => undefined);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/healthz") {
      return json({ ok: true, runtime: "cloudflare-workers", stage: "preview" });
    }

    if (url.pathname === "/api/health/db" && request.method === "GET") {
      return databaseHealth(env);
    }

    // Application API handlers and Better Auth are not enabled until their
    // request-scoped PostgreSQL and authentication adapters are integrated.
    if (url.pathname.startsWith("/api/")) {
      return json(
        { error: "Cloudflare API runtime is not enabled yet.", stage: "preview" },
        503,
      );
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { allow: "GET, HEAD" },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
