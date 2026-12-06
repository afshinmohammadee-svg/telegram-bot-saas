import { createHmac } from "node:crypto";
import { runtimeEnv } from "./cloudflare-context.js";

export function ownerEligibilityHash(email: string): string {
  const key = runtimeEnv("TRIAL_ELIGIBILITY_HMAC_KEY");
  if (!key || !/^[a-f0-9]{64,}$/i.test(key)) {
    throw new Error("TRIAL_ELIGIBILITY_HMAC_KEY is not configured correctly");
  }
  return createHmac("sha256", key)
    .update(email.trim().toLowerCase(), "utf8")
    .digest("hex");
}
