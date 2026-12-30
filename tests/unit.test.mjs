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

import { validateImage, decodeImageDataUrl, isStoredImageRef, exceedsImageQuota, MAX_IMAGES_PER_WORKSPACE } from "../worker/image-assets.ts";

test("workspace image validation uses magic bytes, not declared type", () => {
  assert.equal(validateImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).mimeType, "image/jpeg");
  assert.equal(validateImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).extension, "png");
  assert.throws(() => validateImage(new Uint8Array([0x47, 0x49, 0x46, 0x38]))); // GIF rejected
  assert.throws(() => validateImage(new Uint8Array(300 * 1024 + 1)));
});

test("stored image refs accept legacy data URLs and storage paths only", () => {
  assert.ok(isStoredImageRef("data:image/jpeg;base64,AAAA"));
  assert.ok(isStoredImageRef("/api/workspace-images/123e4567-e89b-12d3-a456-426614174000"));
  assert.ok(!isStoredImageRef("https://evil.example/x.jpg"));
  assert.ok(!isStoredImageRef("/api/workspace-images/../secret"));
  assert.equal(decodeImageDataUrl("data:image/png;base64,iVBORw==")?.length, 4);
  assert.equal(decodeImageDataUrl("not base64!!"), null);
  assert.ok(exceedsImageQuota(MAX_IMAGES_PER_WORKSPACE));
  assert.ok(!exceedsImageQuota(MAX_IMAGES_PER_WORKSPACE - 1));
});

test("license reminders are claimed idempotently in scheduled handler", () => {
  const src = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.ok(src.includes("app_claim_due_license_reminders"));
  assert.ok(src.includes("app_release_license_reminder"));
  const migration = readFileSync(
    new URL("../db/migrations/0046_workspace_images_and_license_reminders.sql", import.meta.url), "utf8");
  assert.match(migration, /UNIQUE \(subscription_id, reminder_days, scheduled_for\)/);
  assert.match(migration, /ON CONFLICT \(subscription_id, reminder_days, scheduled_for\) DO NOTHING/);
});

import { selectDbConnection } from "../worker/db-connection.ts";

test("database connection prefers direct Neon over Hyperdrive", () => {
  assert.deepEqual(
    selectDbConnection({ DATABASE_URL: " postgres://u:p@ep-x-pooler.neon.tech/db ", HYPERDRIVE: { connectionString: "postgres://hd" } }),
    { kind: "neon-direct", connectionString: "postgres://u:p@ep-x-pooler.neon.tech/db" });
  assert.deepEqual(
    selectDbConnection({ HYPERDRIVE: { connectionString: "postgres://hd" } }),
    { kind: "hyperdrive", connectionString: "postgres://hd" });
  assert.throws(() => selectDbConnection({}), /DATABASE_URL/);
  assert.throws(() => selectDbConnection({ DATABASE_URL: "  " }), /DATABASE_URL/);
});

test("query optimizations stay in place", () => {
  const src = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  assert.ok(src.includes("plansCache"), "plans cached in isolate");
  assert.ok(src.includes("-'businessData' AS config"), "bots list strips businessData");
  assert.ok(src.includes("crmSyncAt"), "CRM sync gated");
  assert.ok(!src.includes("text_body,500"), "last message previews capped at 140");
});
