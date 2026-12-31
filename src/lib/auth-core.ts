import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";

// Workers can abandon a lazy dynamic import when the first request is aborted.
// Pre-seed Better Auth's shared stores synchronously before any request is served;
// this also protects runtimes where process.getBuiltinModule is unavailable.
const betterAuthGlobal = ((globalThis as any)[Symbol.for("better-auth:global")] ??= {
  version: "",
  epoch: 1,
  context: {},
}) as { context?: Record<string, unknown> };
betterAuthGlobal.context ??= {};
for (const key of ["requestStateAsyncStorage", "endpointContextAsyncStorage", "adapterAsyncStorage"]) {
  betterAuthGlobal.context[key] ??= new AsyncLocalStorage();
}
import { admin } from "better-auth/plugins";
import type { Pool } from "pg";
import { authAccess, authRoles } from "./auth-permissions.js";
import { normalizeTrialEmail } from "./trial-email.js";

export function createAuth(options: {
  pool: Pool;
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
  setRequestUserId?: (userId: string) => void;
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
      disableSignUp: false,
      autoSignIn: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 72,
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            try {
            options.setRequestUserId?.(user.id);
            const normalizedEmail = normalizeTrialEmail(user.email || "");
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("trial:" + normalizedEmail));
            const eligibilityHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
            const client = await options.pool.connect();
            try {
              await client.query("BEGIN");
              await client.query("SELECT set_config('app.user_id',$1,true)", [user.id]);
              const plan = await client.query("SELECT id, features, max_bots, max_menus, max_visitors FROM public.license_plans WHERE code = 'trial-3d' AND is_active = true LIMIT 1");
              if (!plan.rowCount) throw new Error("Active three-day trial plan is missing");
              await client.query("SAVEPOINT hira_bootstrap").catch(() => {});
              try {
                const entitlement0 = JSON.stringify({ planCode: "trial-3d", planName: "آزمایشی سه‌روزه", ...plan.rows[0].features,
                  limits: { maxBots: plan.rows[0].max_bots, maxMenus: plan.rows[0].max_menus, maxVisitors: plan.rows[0].max_visitors } });
                const endsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
                await client.query(
                  "SELECT public.app_bootstrap_owner_workspace($1,$2,$3,$4,$5::jsonb,$6,'trialing','trial',$6,true)",
                  [user.id, (user.name || "فضای کاری").slice(0, 160), eligibilityHash, plan.rows[0].id, entitlement0, endsAt],
                );
                await client.query("COMMIT");
                return;
              } catch (error: any) { if (error?.code !== "42883") throw error; await client.query("ROLLBACK TO SAVEPOINT hira_bootstrap").catch(() => {}); }
              let workspace = await client.query(
                `INSERT INTO public.workspaces (owner_user_id, name, slug)
                 VALUES ($1, $2, 'ws-' || substr(md5($1), 1, 20))
                 ON CONFLICT (slug) DO NOTHING
                 RETURNING id`,
                [user.id, (user.name || "فضای کاری").slice(0, 160)],
              );
              if (!workspace.rowCount) {
                workspace = await client.query(
                  "SELECT id FROM public.workspaces WHERE owner_user_id=$1 ORDER BY created_at LIMIT 1",
                  [user.id],
                );
              }
              if (!workspace.rowCount) {
                workspace = await client.query(
                  "INSERT INTO public.workspaces(owner_user_id,name,slug) VALUES($1,$2,$3) RETURNING id",
                  [user.id, (user.name || "فضای کاری").slice(0, 160), "ws-" + crypto.randomUUID().replace(/-/g, "")],
                );
              }
              const workspaceId = workspace.rows[0].id as string;
              await client.query(
                `INSERT INTO public.workspace_members (workspace_id, user_id, role, permissions, invited_by)
                 VALUES ($1, $2, 'owner', '{}'::jsonb, $2)
                 ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'owner'
                 WHERE public.workspace_members.role <> 'owner'`,
                [workspaceId, user.id],
              );
              const entitlement = JSON.stringify({ planCode: "trial-3d", planName: "آزمایشی سه‌روزه", ...plan.rows[0].features,
                limits: { maxBots: plan.rows[0].max_bots, maxMenus: plan.rows[0].max_menus, maxVisitors: plan.rows[0].max_visitors } });
              const trial = await client.query(
                `INSERT INTO public.trial_claims
                   (owner_eligibility_hash, workspace_id, owner_user_id, profile_types, status, ends_at, entitlement_snapshot)
                 VALUES ($1, $2, $3, ARRAY['insurance','services','products']::text[], 'active', now() + interval '3 days', $4::jsonb)
                 ON CONFLICT (owner_eligibility_hash) DO NOTHING RETURNING id, ends_at`,
                [eligibilityHash, workspaceId, user.id, entitlement],
              );
              if (trial.rowCount) {
                const trialId = trial.rows[0].id as string;
                await client.query(
                  `INSERT INTO public.workspace_subscriptions
                    (workspace_id, plan_id, status, billing_interval, currency_code, amount_minor, entitlement_snapshot,
                     starts_at, current_period_starts_at, current_period_ends_at, trial_claim_id, created_by)
                   VALUES ($1, $2, 'trialing', 'trial', 'IRR', 0, $3::jsonb, now(), now(), $4, $5, $6)`,
                  [workspaceId, plan.rows[0].id, entitlement, trial.rows[0].ends_at, trialId, user.id],
                );
                await client.query(
                  "INSERT INTO public.trial_events (trial_claim_id, event_type, actor_user_id, metadata) VALUES ($1, 'started', $2, $3::jsonb)",
                  [trialId, user.id, JSON.stringify({ source: "public_signup", planCode: "trial-3d" })],
                );
              }
              await client.query(
                `INSERT INTO public.subscriptions (user_id, starts_at, expires_at, created_by, workspace_id)
                 VALUES ($1, now(), now() + interval '3 days', $1, $2) ON CONFLICT (user_id) DO NOTHING`,
                [user.id, workspaceId],
              );
              await client.query("COMMIT");
            } catch (error) { await client.query("ROLLBACK"); throw error; }
            finally { client.release(); }
            } catch (error) { console.error("Trial provisioning after signup failed", error); }
          },
        },
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 3600, max: 5 },
      },
    },
    advanced: { useSecureCookies: true },
    plugins: [
      admin({
        ac: authAccess,
        roles: authRoles,
        defaultRole: "user",
        adminRoles: ["super_admin"],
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
