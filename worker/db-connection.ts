import { Pool as PgPool } from "pg";
import type { Pool } from "pg";
import { Pool as NeonPool } from "@neondatabase/serverless";

// Database connection selection for the Worker.
//
// Preferred: direct Neon connection via @neondatabase/serverless (WebSocket),
// using the DATABASE_URL Worker secret (Neon *pooled* connection string,
// host contains "-pooler"). This bypasses Cloudflare Hyperdrive entirely,
// so Hyperdrive's daily query limit no longer applies. The Neon Pool is
// pg-compatible (same query/connect/BEGIN/COMMIT API), and the pooled
// endpoint uses transaction pooling exactly like Hyperdrive did, so the
// transaction-local RLS context (set_config(..., true) + runtime role)
// behaves identically.
//
// Fallback: Hyperdrive binding, used only when DATABASE_URL is not set,
// so deploys keep working until the secret is configured. Once DATABASE_URL
// is set in Cloudflare, the HYPERDRIVE binding can be removed from
// wrangler.jsonc.

export interface DbConnectionEnv {
  DATABASE_URL?: string;
  HYPERDRIVE?: { connectionString: string };
}

export type DbConnectionKind = "neon-direct" | "hyperdrive";

export function selectDbConnection(env: DbConnectionEnv): {
  kind: DbConnectionKind;
  connectionString: string;
} {
  const direct = env.DATABASE_URL?.trim();
  if (direct) return { kind: "neon-direct", connectionString: direct };
  const hyperdrive = env.HYPERDRIVE?.connectionString?.trim();
  if (hyperdrive) return { kind: "hyperdrive", connectionString: hyperdrive };
  throw new Error(
    "Database is not configured: set the DATABASE_URL Worker secret " +
      "(Neon pooled connection string) or bind HYPERDRIVE.",
  );
}

export function createDbPool(env: DbConnectionEnv): Pool {
  const { kind, connectionString } = selectDbConnection(env);
  if (kind === "neon-direct") {
    // WebSocket transport; no TCP socket or Hyperdrive proxy involved.
    return new NeonPool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 8_000,
    }) as unknown as Pool;
  }
  return new PgPool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
  });
}
