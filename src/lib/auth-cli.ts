import { createAuth } from "./auth.js";

// Better Auth CLI loads this config in a Node process with DATABASE_URL and
// BETTER_AUTH_SECRET supplied by the operator's private environment.
export const auth = createAuth(process.env).auth;
