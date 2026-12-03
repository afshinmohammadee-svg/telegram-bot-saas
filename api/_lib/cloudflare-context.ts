import { AsyncLocalStorage } from "node:async_hooks";
import type { Client } from "pg";

export interface CloudflareRuntimeContext {
  databaseUrl: string;
  variables: Record<string, string | undefined>;
  databaseClient?: Client;
  ai?: { run(model:string,input:Record<string,unknown>):Promise<unknown> };
}

const runtime = new AsyncLocalStorage<CloudflareRuntimeContext>();

export function withCloudflareRuntime<T>(context: CloudflareRuntimeContext, callback: () => T): T {
  return runtime.run(context, callback);
}

export function runtimeEnv(name: string): string | undefined {
  return runtime.getStore()?.variables[name] ?? process.env[name];
}

export function runtimeVariables(): Record<string, string | undefined> {
  const variables = runtime.getStore()?.variables;
  return variables ?? { ...process.env };
}

export function hasCloudflareRuntime(): boolean { return runtime.getStore() !== undefined; }

export function runtimeClient(): Client | undefined { return runtime.getStore()?.databaseClient; }

export function runtimeAI(): CloudflareRuntimeContext['ai'] { return runtime.getStore()?.ai; }

export function runtimeDatabaseUrl(): string | undefined {
  return runtime.getStore()?.databaseUrl ?? process.env.DATABASE_URL;
}
