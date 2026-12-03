import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import type { Pool } from "pg";
import { authAccess, authRoles } from "./auth-permissions.js";

export function createAuth(options: {
  pool: Pool;
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
}) {
  return betterAuth({
    appName: "تلگرام‌یار",
    database: options.pool,
    secret: options.secret,
    baseURL: options.baseURL,
    trustedOrigins: options.trustedOrigins,
    user: {
      fields: {
        emailVerified: "email_verified",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
    },
    session: {
      fields: {
        expiresAt: "expires_at",
        createdAt: "created_at",
        updatedAt: "updated_at",
        ipAddress: "ip_address",
        userAgent: "user_agent",
        userId: "user_id",
      },
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    account: {
      fields: {
        accountId: "account_id",
        providerId: "provider_id",
        userId: "user_id",
        accessToken: "access_token",
        refreshToken: "refresh_token",
        idToken: "id_token",
        accessTokenExpiresAt: "access_token_expires_at",
        refreshTokenExpiresAt: "refresh_token_expires_at",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
    },
    verification: {
      fields: {
        expiresAt: "expires_at",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    advanced: { useSecureCookies: true },
    plugins: [
      admin({
        ac: authAccess,
        roles: authRoles,
        defaultRole: "user",
        schema: {
          user: {
            fields: {
              banReason: "ban_reason",
              banExpires: "ban_expires",
            },
          },
          session: {
            fields: { impersonatedBy: "impersonated_by" },
          },
        },
      }),
    ],
  });
}
