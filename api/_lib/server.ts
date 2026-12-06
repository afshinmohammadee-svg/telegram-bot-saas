import { createHash, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Client, Pool } from "pg";
import { createAuth } from "../../src/lib/auth.js";
import { hasCloudflareRuntime, runtimeClient, runtimeDatabaseUrl, runtimeEnv, runtimeVariables } from "./cloudflare-context.js";

function connectionString() {
  const value = runtimeDatabaseUrl();
  if (!value) throw new Error("DATABASE_URL or Hyperdrive binding is not configured");
  // Hyperdrive provides its own managed connection string and TLS settings.
  // Preserve it verbatim in Workers; retain strict verification for direct Node deployments.
  return hasCloudflareRuntime() ? value : value.replace(/([?&]sslmode=)require(?=(&|$))/i, "$1verify-full");
}

// Node deployments retain a shared Pool. Worker requests instead use one
// request-scoped pg.Client; Hyperdrive owns the upstream connection pool.
const nodeDatabaseUrl = !hasCloudflareRuntime() ? process.env.DATABASE_URL : undefined;
const nodePool = nodeDatabaseUrl ? new Pool({
  connectionString: nodeDatabaseUrl.replace(/([?&]sslmode=)require(?=(&|$))/i, "$1verify-full"),
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
}) : undefined;

export const db = {
  async query(text: string, values?: unknown[]) {
    const requestClient = runtimeClient();
    if (requestClient) return requestClient.query(text, values as never[]);
    if (nodePool) return nodePool.query(text, values as never[]);
    const client = new Client({ connectionString: connectionString() });
    await client.connect();
    try { return await client.query(text, values as never[]); }
    finally { await client.end().catch(() => undefined); }
  },
  async connect() {
    if (!hasCloudflareRuntime() && nodePool) return nodePool.connect();
    const client = new Client({ connectionString: connectionString() });
    await client.connect();
    return Object.assign(client, { release: () => { void client.end(); } });
  },
};

export type ApiRequest = IncomingMessage & { query: Record<string, string | string[] | undefined>; body?: unknown; rawBody?: string };
export type ApiResponse = ServerResponse & { status?: (code: number) => ApiResponse; json?: (value: unknown) => void };

export function json(res: ApiResponse, status: number, value: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(value));
}

export function bodyOf(req: ApiRequest): Record<string, unknown> {
  if (req.body && typeof req.body === "object") return req.body as Record<string, unknown>;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body) as Record<string, unknown>; } catch { return {}; }
  }
  return {};
}

export async function currentUser(req: ApiRequest) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) headers.set(key, value.join(", "));
    else if (value !== undefined) headers.set(key, value);
  }
  const variables = { ...runtimeVariables(), DATABASE_URL: connectionString() };
  const { auth, pool } = createAuth(variables);
  try {
    const session = await auth.api.getSession({ headers });
    return session?.user ?? null;
  } finally {
    await pool.end();
  }
}

export async function requireUser(req: ApiRequest, res: ApiResponse) {
  const user = await currentUser(req);
  if (!user) {
    json(res, 401, { error: "برای ادامه وارد حساب شوید." });
    return null;
  }
  return user;
}

export function encryptionKey(): Buffer {
  const raw = runtimeEnv("BOT_TOKEN_ENCRYPTION_KEY");
  if (!raw) throw new Error("BOT_TOKEN_ENCRYPTION_KEY is not configured");
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  const decoded = Buffer.from(raw, "base64");
  if (decoded.length === 32) return decoded;
  return createHash("sha256").update(raw, "utf8").digest();
}

export function encryptToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptToken(payload: string): string {
  const [version, iv, tag, data] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unsupported encrypted token format");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function safeEqualHex(a: string, b: string) {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export async function telegram<T>(token: string, method: string, payload: Record<string, unknown> = {}): Promise<T> {
  // Retry only read-only Telegram methods: retrying sendMessage/sendPhoto after
  // a lost response could create duplicate customer-visible messages.
  const retryable = new Set(["getMe", "getFile", "getWebhookInfo", "getChat", "getChatMember"]);
  let response: Response;
  for (let attempt = 0; ; attempt += 1) {
    try {
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      break;
    } catch (error) {
      if (!retryable.has(method) || attempt >= 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  const result = await response.json() as { ok?: boolean; result?: T; description?: string };
  if (!response.ok || !result.ok) throw new Error(result.description || `Telegram API error: ${response.status}`);
  return result.result as T;
}

export async function ownedBot(userId: string, botId?: string) {
  const result = await db.query(
    `SELECT b.*, s.encrypted_token
       FROM bots b LEFT JOIN bot_secrets s ON s.bot_id=b.id
      WHERE b.owner_id=$1 ${botId ? "AND b.id=$2" : ""} ORDER BY b.created_at DESC LIMIT 1`,
    botId ? [userId, botId] : [userId],
  );
  return result.rows[0] ?? null;
}

// License instances are the source of truth. Legacy subscriptions are consulted
// only for accounts that have never received a license record.
export async function subscriptionActive(userId: string) {
  const license = await db.query(
    `SELECT expires_at FROM licenses
      WHERE user_id=$1 AND status='active' AND starts_at<=now() AND expires_at>now()
      ORDER BY expires_at DESC LIMIT 1`,
    [userId],
  );
  if (license.rowCount) return license.rows[0];

  const hasLicenseHistory = await db.query(
    "SELECT 1 FROM licenses WHERE user_id=$1 LIMIT 1",
    [userId],
  );
  if (hasLicenseHistory.rowCount) return null;

  const legacy = await db.query(
    "SELECT expires_at FROM subscriptions WHERE user_id=$1 AND starts_at<=now() AND expires_at>now() LIMIT 1",
    [userId],
  );
  return legacy.rows[0] ?? null;
}
