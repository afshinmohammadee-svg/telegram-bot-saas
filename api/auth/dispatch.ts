import { toNodeHandler } from "better-auth/node";
import { createAuth } from "../../src/lib/auth.js";

type AuthHandler = ReturnType<typeof toNodeHandler>;
type AuthRequest = Parameters<AuthHandler>[0] & {
  query: Record<string, string | string[] | undefined>;
};

export default function handler(
  req: AuthRequest,
  res: Parameters<AuthHandler>[1],
) {
  const { auth, pool } = createAuth(process.env);
  const authHandler = toNodeHandler(auth);
  const rawPath = req.query.__authPath;
  const authPath = Array.isArray(rawPath) ? rawPath.join("/") : rawPath;

  if (!authPath || typeof authPath !== "string") {
    res.statusCode = 400;
    res.end("Missing authentication route");
    void pool.end();
    return;
  }

  const url = new URL(req.url || "/", "http://localhost");
  url.searchParams.delete("__authPath");
  req.url = `/api/auth/${authPath}${url.searchParams.size ? `?${url.searchParams.toString()}` : ""}`;

  const result = authHandler(req, res);
  if (result && typeof (result as Promise<unknown>).finally === "function") return (result as Promise<unknown>).finally(() => pool.end());
  void pool.end();
  return result;
}
