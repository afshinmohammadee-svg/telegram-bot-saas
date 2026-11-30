const baseUrl = "https://telegram-bot-saas-cloudflare-preview.afshinmohammadee.workers.dev";

async function request(path) {
  const response = await fetch(new URL(path, baseUrl), { signal: AbortSignal.timeout(15000) });
  const body = await response.text();
  return { response, body };
}

const health = await request("/healthz");
if (!health.response.ok) throw new Error(`Worker health failed: HTTP ${health.response.status}`);
const healthJson = JSON.parse(health.body);
if (healthJson.runtime !== "cloudflare-workers" || healthJson.stage !== "preview") {
  throw new Error("Worker health payload did not identify the Preview runtime.");
}
console.log("PASS /healthz");

const database = await request("/api/health/db");
if (!database.response.ok) {
  throw new Error(`Hyperdrive database health failed: HTTP ${database.response.status}; ${database.body.slice(0, 200)}`);
}
const databaseJson = JSON.parse(database.body);
if (databaseJson.ok !== true || databaseJson.connected !== true || databaseJson.database !== "neon") {
  throw new Error("Hyperdrive did not confirm a live Neon database connection.");
}
console.log("PASS /api/health/db");

const home = await request("/");
if (!home.response.ok || !home.response.headers.get("content-type")?.includes("text/html")) {
  throw new Error(`Static frontend health failed: HTTP ${home.response.status}`);
}
console.log("PASS / (static frontend)");
