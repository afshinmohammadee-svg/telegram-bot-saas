import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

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

const source = await readFile(resolve(process.cwd(), ".env.local"), "utf8").catch(() => {
  throw new Error(".env.local was not found. Create it locally; never commit it.");
});
const env = parseEnv(source);
if (!env.CLOUDFLARE_WORKERS_API_TOKEN) throw new Error("CLOUDFLARE_WORKERS_API_TOKEN is missing from .env.local.");

const command = process.platform === "win32" ? "npx.cmd" : "npx";
const child = spawn(command, ["--yes", "wrangler@4.169.1", "deploy"], {
  cwd: process.cwd(),
  env: { ...process.env, CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_WORKERS_API_TOKEN, CLOUDFLARE_ACCOUNT_ID: "7712ea92c0cd4ad5203bef267109dd30" },
  stdio: "inherit",
  shell: process.platform === "win32",
});
const code = await new Promise((resolveExit, reject) => {
  child.once("error", reject);
  child.once("exit", (exitCode) => resolveExit(exitCode ?? 1));
});
if (code !== 0) throw new Error(`Wrangler Preview deployment failed with exit code ${code}. Secret values were not printed by this helper.`);
