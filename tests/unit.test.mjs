import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeTrialEmail } from "../src/lib/trial-email.ts";

test("trial email normalization blocks gmail alias reuse", () => {
  assert.equal(normalizeTrialEmail(" A.B+promo@GoogleMail.com "), "ab@gmail.com");
  assert.equal(normalizeTrialEmail("user+tag@example.com"), "user@example.com");
  assert.equal(normalizeTrialEmail("User@Example.COM"), "user@example.com");
});

test("worker preview bypass is hostname gated", () => {
  const src = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.ok(src.includes('previewOtpBypass=isPreviewHostRequest(env,request)'));
  assert.doesNotMatch(src, /previewOtpBypass=env\.DEPLOY_ENV/);
});

test("no unverified TLS to database", () => {
  for (const f of ["../src/lib/auth.ts", "../api/bots.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /rejectUnauthorized:\s*false/);
  }
});

test("auth hardening config", () => {
  const src = readFileSync(new URL("../src/lib/auth-core.ts", import.meta.url), "utf8");
  assert.match(src, /minPasswordLength: 12/);
  assert.match(src, /"\/sign-up\/email": \{ window: 3600, max: 5 \}/);
  assert.doesNotMatch(src, /encode\(user\.id\)/);
});
