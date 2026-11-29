import { readFileSync, writeFileSync } from "node:fs";

const ACCOUNT_ID = "7712ea92c0cd4ad5203bef267109dd30";
const CONFIG_NAME = "telegram-saas-neon-preview";
const BINDING_NAME = "HYPERDRIVE";

function readLocalEnv() {
  let source;
  try {
    source = readFileSync(".env.local", "utf8");
  } catch {
    throw new Error("Missing .env.local. Keep the preview DB URL and Cloudflare API token in this git-ignored file.");
  }

  const values = {};
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

function parseDatabaseUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("CLOUDFLARE_PREVIEW_DATABASE_URL is not a valid URL.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("CLOUDFLARE_PREVIEW_DATABASE_URL must use postgres:// or postgresql://.");
  }
  if (!url.hostname || !url.username || !url.password || !url.pathname || url.pathname === "/") {
    throw new Error("The preview database URL is missing a required connection field.");
  }
  return {
    scheme: url.protocol.slice(0, -1),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    host: url.hostname,
    port: Number(url.port || 5432),
    database: decodeURIComponent(url.pathname.slice(1)),
  };
}

async function main() {
  const values = readLocalEnv();
  const rawUrl = values.CLOUDFLARE_PREVIEW_DATABASE_URL;
  const apiToken = values.CLOUDFLARE_API_TOKEN;

  if (!rawUrl) throw new Error("CLOUDFLARE_PREVIEW_DATABASE_URL is missing from .env.local.");
  if (!apiToken) throw new Error("CLOUDFLARE_API_TOKEN is missing from .env.local. Use a scoped token with Hyperdrive Edit permission.");
  const origin = parseDatabaseUrl(rawUrl);
  if (origin.host !== "ep-dawn-darkness-bh1ca0ya-pooler.c-10.eu-central-1.aws.neon.tech") {
    throw new Error("The configured database host does not match the approved Neon Preview branch. No Cloudflare resource was created.");
  }
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/hyperdrive/configs`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: CONFIG_NAME,
      origin,
      caching: { disabled: true },
    }),
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Cloudflare returned an unreadable response. No connection details were printed.");
  }
  if (!response.ok || !payload?.success || !payload?.result?.id) {
    const messages = Array.isArray(payload?.errors)
      ? payload.errors.map((item) => item?.message).filter(Boolean).join("; ")
      : "";
    throw new Error(messages || `Cloudflare Hyperdrive creation failed (HTTP ${response.status}).`);
  }

  const configPath = "wrangler.jsonc";
  let config;
  try {
    config = JSON.parse(readFileSync(configPath, "utf8"));
  } catch {
    throw new Error("Could not parse wrangler.jsonc; Hyperdrive was created, but the binding was not written. Keep the returned config ID private and add it manually.");
  }

  config.hyperdrive = Array.isArray(config.hyperdrive) ? config.hyperdrive : [];
  config.hyperdrive = config.hyperdrive.filter((entry) => entry.binding !== BINDING_NAME);
  config.hyperdrive.push({ binding: BINDING_NAME, id: payload.result.id });
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");

  console.log("Cloudflare Hyperdrive preview config created and HYPERDRIVE binding written to wrangler.jsonc.");
  console.log("Connection details were not printed. Keep .env.local private and commit only wrangler.jsonc.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Hyperdrive setup failed.");
  process.exitCode = 1;
});
