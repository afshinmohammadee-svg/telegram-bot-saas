import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const ACCOUNT_ID = "7712ea92c0cd4ad5203bef267109dd30";
const WORKER_NAME = "telegram-bot-saas-cloudflare-preview";
const ENV_FILE = resolve(process.cwd(), ".env.local");

function parseEnv(source) {
  const values = {};
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try { value = JSON.parse(value); } catch { throw new Error(`Invalid quoted value for ${match[1]} in .env.local`); }
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    values[match[1]] = value;
  }
  return values;
}

const source = await readFile(ENV_FILE, "utf8").catch(() => {
  throw new Error(".env.local was not found. Create it locally; never commit it.");
});
const env = parseEnv(source);
const apiToken = env.CLOUDFLARE_API_TOKEN;
if (!apiToken) throw new Error("CLOUDFLARE_API_TOKEN is missing from .env.local.");

const required = [
  "BETTER_AUTH_SECRET",
  "BOT_TOKEN_ENCRYPTION_KEY",
  "NEON_S3_ACCESS_KEY_ID",
  "NEON_S3_SECRET_ACCESS_KEY",
  "NEON_S3_BUCKET",
  "NEON_S3_ENDPOINT",
  "NEON_S3_REGION",
];
const missing = required.filter((name) => !env[name]);
if (missing.length) throw new Error(`Missing Preview settings in .env.local: ${missing.join(", ")}`);

const names = [
  ...required,
  "MANAGEMENT_BOT_TOKEN",
  "MANAGEMENT_BOT_USERNAME",
  "MANAGEMENT_BOT_WEBHOOK_SECRET",
  "CRON_SECRET",
  "PLATFORM_SUPERADMIN_TELEGRAM_IDS",
];
const secrets = {};
for (const name of names) {
  if (env[name]) secrets[name] = { name, type: "secret_text", text: env[name] };
}
// Do not permit Preview code to reconnect any customer or production webhook by default.
secrets.ALLOW_PREVIEW_TELEGRAM_WEBHOOK = {
  name: "ALLOW_PREVIEW_TELEGRAM_WEBHOOK",
  type: "secret_text",
  text: "false",
};

const response = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/workers/scripts/${WORKER_NAME}/secrets-bulk`,
  {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${apiToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ secrets }),
  },
);
if (!response.ok) {
  throw new Error(`Cloudflare rejected the Preview secret update (HTTP ${response.status}). Check the token's Workers Scripts Write permission and that the Preview Worker has been deployed. Response details are hidden.`);
}
const result = await response.json();
if (!result.success) throw new Error("Cloudflare did not accept the Preview secret update. Response details are hidden.");
console.log(`Uploaded ${Object.keys(secrets).length} Preview secret bindings to ${WORKER_NAME}. Secret values were not printed.`);
