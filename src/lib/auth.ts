import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { Pool } from "pg";
import { authAccess, authRoles } from "./auth-permissions.js";

type AuthEnvironment = Record<string, string | undefined>;

export function createAuth(env: AuthEnvironment) {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not configured");
  // Hyperdrive supplies a managed connection string; do not rewrite its TLS parameters.
  const secureDatabaseUrl = env.DEPLOY_ENV === "cloudflare-preview"
    ? databaseUrl
    : databaseUrl.replace(/([?&]sslmode=)require(?=(&|$))/i, "$1verify-full");
  if (!env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is not configured");

  const pool = new Pool({
    connectionString: secureDatabaseUrl,
    max: 2,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 10_000,
  });

  const origins = new Set<string>([
    "http://localhost:5173",
    "https://telegram-bot-saas-git-fix-auth-nested-routes-afshin7.vercel.app",
    "https://telegram-bot-saas-git-feat-license-customer-menu-a5fd88-afshin7.vercel.app",
    "https://telegram-bot-saas-f7etw17sz-afshin7.vercel.app",
  ]);
  for (const value of [env.APP_URL, env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL]) {
    if (!value) continue;
    origins.add(value.startsWith("http") ? value : `https://${value}`);
  }

  const baseURL = env.BETTER_AUTH_URL ||
    (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` :
      env.VERCEL_URL ? `https://${env.VERCEL_URL}` : env.APP_URL || "http://localhost:5173");

  const auth = betterAuth({
    appName: "تلگرام‌یار",
    database: pool,
    secret: env.BETTER_AUTH_SECRET,
    baseURL,
    trustedOrigins: [...origins],
    user: { fields: { emailVerified: "email_verified", createdAt: "created_at", updatedAt: "updated_at" } },
    session: {
      fields: { expiresAt: "expires_at", createdAt: "created_at", updatedAt: "updated_at", ipAddress: "ip_address", userAgent: "user_agent", userId: "user_id" },
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    account: {
      fields: { accountId: "account_id", providerId: "provider_id", userId: "user_id", accessToken: "access_token", refreshToken: "refresh_token", idToken: "id_token", accessTokenExpiresAt: "access_token_expires_at", refreshTokenExpiresAt: "refresh_token_expires_at", createdAt: "created_at", updatedAt: "updated_at" },
    },
    verification: { fields: { expiresAt: "expires_at", createdAt: "created_at", updatedAt: "updated_at" } },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12, maxPasswordLength: 128 },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-real-ip"] },
      useSecureCookies: env.NODE_ENV === "production" || env.DEPLOY_ENV === "cloudflare-preview" || env.DEPLOY_ENV === "production",
    },
    plugins: [admin({
      ac: authAccess,
      roles: authRoles,
      defaultRole: "user",
      schema: {
        user: { fields: { banReason: "ban_reason", banExpires: "ban_expires" } },
        session: { fields: { impersonatedBy: "impersonated_by" } },
      },
    })],
  });
  return { auth, pool };
}

// Call createAuth() inside each request. Avoid opening a database pool at module load,
// which is not safe in the Workers runtime.
