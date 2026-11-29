interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/healthz") {
      return json({ ok: true, runtime: "cloudflare-workers", stage: "scaffold" });
    }

    // Do not accept production traffic until Node-style API handlers,
    // Better Auth, PostgreSQL and object-storage adapters are implemented
    // and covered by integration tests.
    if (url.pathname.startsWith("/api/")) {
      return json(
        { error: "Cloudflare API runtime is not enabled yet.", stage: "scaffold" },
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
