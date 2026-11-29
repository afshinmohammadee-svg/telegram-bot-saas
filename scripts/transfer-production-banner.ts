import { createHash } from "node:crypto";
import { Pool } from "pg";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";

const BOT_ID = "797ec808-d42c-4939-b451-8b8c815abdf5";
const IMAGE_ID = "34415f5e-c31a-4c4d-a871-eb84fb2944c7";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

const sourcePool = new Pool({ connectionString: required("SOURCE_DATABASE_URL"), max: 1 });
const targetPool = new Pool({ connectionString: required("TARGET_DATABASE_URL"), max: 1 });

const sourceS3 = new S3Client({
  region: required("SOURCE_S3_REGION"),
  endpoint: required("SOURCE_S3_ENDPOINT"),
  forcePathStyle: true,
  credentials: {
    accessKeyId: required("SOURCE_S3_ACCESS_KEY_ID"),
    secretAccessKey: required("SOURCE_S3_SECRET_ACCESS_KEY"),
  },
});
const targetS3 = new S3Client({
  region: required("TARGET_S3_REGION"),
  endpoint: required("TARGET_S3_ENDPOINT"),
  forcePathStyle: true,
  credentials: {
    accessKeyId: required("TARGET_S3_ACCESS_KEY_ID"),
    secretAccessKey: required("TARGET_S3_SECRET_ACCESS_KEY"),
  },
});

async function main() {
  const source = await sourcePool.query(
    "SELECT id, bot_id, kind, menu_id, object_key, mime_type, size_bytes, sha256, status, created_at, updated_at FROM bot_images WHERE id = $1 AND bot_id = $2",
    [IMAGE_ID, BOT_ID],
  );
  if (source.rowCount !== 1) throw new Error("Expected source banner metadata row was not found exactly once.");
  const row = source.rows[0];

  const bot = await targetPool.query("SELECT id FROM bots WHERE id = $1", [BOT_ID]);
  if (bot.rowCount !== 1) throw new Error("Matching Production bot was not found.");
  const existing = await targetPool.query("SELECT id FROM bot_images WHERE id = $1 OR object_key = $2", [IMAGE_ID, row.object_key]);
  if (existing.rowCount) throw new Error("Production already has a conflicting banner metadata row.");

  const object = await sourceS3.send(new GetObjectCommand({ Bucket: "menu-assets", Key: row.object_key }));
  const bytes = Buffer.from(await object.Body!.transformToByteArray());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (bytes.length !== Number(row.size_bytes) || digest !== row.sha256) {
    throw new Error("Source banner failed size/SHA-256 verification; nothing was written to Production.");
  }

  await targetS3.send(new PutObjectCommand({
    Bucket: "menu-assets",
    Key: row.object_key,
    Body: bytes,
    ContentType: row.mime_type,
    ContentLength: bytes.length,
  }));

  const uploaded = await targetS3.send(new HeadObjectCommand({ Bucket: "menu-assets", Key: row.object_key }));
  if (Number(uploaded.ContentLength) !== bytes.length) throw new Error("Production object size verification failed.");

  await targetPool.query(
    "INSERT INTO bot_images (id, bot_id, kind, menu_id, object_key, mime_type, size_bytes, sha256, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
    [row.id, row.bot_id, row.kind, row.menu_id, row.object_key, row.mime_type, row.size_bytes, row.sha256, row.status, row.created_at, row.updated_at],
  );

  const verify = await targetPool.query("SELECT id, size_bytes, sha256, status FROM bot_images WHERE id = $1", [IMAGE_ID]);
  if (verify.rowCount !== 1 || verify.rows[0].sha256 !== digest || Number(verify.rows[0].size_bytes) !== bytes.length) {
    throw new Error("Production metadata verification failed.");
  }

  console.log(`Success: transferred and verified Production banner image (${bytes.length} bytes). No image contents or credentials were displayed.`);
}

main()
  .catch((error) => {
    console.error("Banner transfer failed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    sourceS3.destroy();
    targetS3.destroy();
    await Promise.allSettled([sourcePool.end(), targetPool.end()]);
  });
