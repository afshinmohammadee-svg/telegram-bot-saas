import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare/worker.ts";

function env() {
  return {
    ASSETS: {
      fetch: async (request: Request) =>
        new Response(new URL(request.url).pathname, { status: 200 }),
    },
  };
}

test("health endpoint identifies the Cloudflare production runtime", async () => {
  const response = await worker.fetch(new Request("https://example.test/healthz"), env());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    runtime: "cloudflare-workers",
    stage: "production",
  });
});

test("Neon health endpoint fails safely when Hyperdrive is not bound", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/health/db"), env());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    ok: false,
    database: "neon",
    error: "Hyperdrive binding is not configured",
  });
});

test("API routes require a configured Hyperdrive binding", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/telegram/webhook"), env());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "Hyperdrive binding is not configured" });
});

test("static requests are delegated to the Assets binding", async () => {
  const response = await worker.fetch(new Request("https://example.test/dashboard"), env());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "/dashboard");
});

test("non-read methods are rejected for static paths", async () => {
  const response = await worker.fetch(new Request("https://example.test/", { method: "POST" }), env());
  assert.equal(response.status, 405);
});


test("Worker dispatches unknown API paths through the request adapter", async () => {
  const bindings = { ...env(), HYPERDRIVE: { connectionString: "postgres://preview.invalid/telegram_saas" } };
  const response = await worker.fetch(new Request("https://example.test/api/not-a-real-route"), bindings);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "API route not found" });
});
