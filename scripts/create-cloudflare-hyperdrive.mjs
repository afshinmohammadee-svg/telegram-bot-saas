import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const envPath = ".env.local";
let source;
try {
  source = readFileSync(envPath, "utf8");
} catch {
  console.error("Missing .env.local. Keep CLOUDFLARE_PREVIEW_DATABASE_URL in that local file; do not paste it into chat.");
  process.exit(1);
}

function readEnv(name) {
  const line = source.split(/\r?\n/).find((entry) => entry.trim().startsWith(name + "="));
  if (!line) return undefined;
  let value = line.slice(line.indexOf("=") + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  return value;
}

const connectionString = readEnv("CLOUDFLARE_PREVIEW_DATABASE_URL");
if (!connectionString || !/^postgres(?:ql)?:\/\//i.test(connectionString)) {
  console.error("CLOUDFLARE_PREVIEW_CLOUDFLARE_PREVIEW_DATABASE_URL is missing or is not a PostgreSQL URL in .env.local.");
  process.exit(1);
}

console.log("Creating Cloudflare Hyperdrive config for the existing Neon database...");
const result = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  [
    "wrangler@4.169.1", "hyperdrive", "create", "telegram-saas-neon-preview",
    "--connection-string", connectionString,
    "--binding", "HYPERDRIVE",
    "--update-config",
  ],
  { stdio: "inherit", shell: process.platform === "win32" },
);
if (result.error) {
  console.error("Could not start Wrangler:", result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
