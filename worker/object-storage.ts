// S3-compatible object storage (Neon Object Storage) for workspace images.
// Ported from production branch api/_lib/object-storage.ts, adapted to the
// Worker runtime: AWS Signature V4 signing with WebCrypto instead of the
// Node AWS SDK, so no extra dependency is needed.
export interface ObjectStorageEnv {
  NEON_S3_REGION?: string;
  NEON_S3_ENDPOINT?: string;
  NEON_S3_BUCKET?: string;
  NEON_S3_ACCESS_KEY_ID?: string;
  NEON_S3_SECRET_ACCESS_KEY?: string;
}

export function objectStorageConfigured(env: ObjectStorageEnv): boolean {
  return Boolean(
    env.NEON_S3_REGION?.trim() &&
    env.NEON_S3_ENDPOINT?.trim() &&
    env.NEON_S3_BUCKET?.trim() &&
    env.NEON_S3_ACCESS_KEY_ID?.trim() &&
    env.NEON_S3_SECRET_ACCESS_KEY?.trim(),
  );
}

function required(env: ObjectStorageEnv, name: keyof ObjectStorageEnv): string {
  const value = env[name]?.trim();
  if (!value) throw new Error("Object storage is not configured");
  return value;
}

const encoder = new TextEncoder();

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data) as BufferSource);
}

async function signedRequest(
  env: ObjectStorageEnv,
  method: "PUT" | "GET" | "DELETE",
  key: string,
  body?: Uint8Array,
  contentType?: string,
): Promise<Response> {
  const region = required(env, "NEON_S3_REGION");
  const endpoint = required(env, "NEON_S3_ENDPOINT").replace(/\/$/, "");
  const bucket = required(env, "NEON_S3_BUCKET");
  const accessKeyId = required(env, "NEON_S3_ACCESS_KEY_ID");
  const secretAccessKey = required(env, "NEON_S3_SECRET_ACCESS_KEY");

  // Path-style addressing (forcePathStyle in the original AWS SDK client).
  const url = new URL(`${endpoint}/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(body ?? new Uint8Array());

  const headers: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (contentType) headers["content-type"] = contentType;
  const signedHeaderNames = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaderNames.map(name => `${name}:${headers[name]}\n`).join("");
  const canonicalRequest = [
    method,
    url.pathname,
    "",
    canonicalHeaders,
    signedHeaderNames.join(";"),
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonicalRequest)].join("\n");
  const kDate = await hmac(encoder.encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, "s3");
  const kSigning = await hmac(kService, "aws4_request");
  const signatureBuffer = await hmac(kSigning, stringToSign);
  const signature = [...new Uint8Array(signatureBuffer)].map(b => b.toString(16).padStart(2, "0")).join("");

  const requestHeaders: Record<string, string> = {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    Authorization:
      `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, ` +
      `SignedHeaders=${signedHeaderNames.join(";")}, Signature=${signature}`,
  };
  if (contentType) requestHeaders["content-type"] = contentType;

  return fetch(url.toString(), {
    method,
    headers: requestHeaders,
    body: body ? (body as BodyInit) : undefined,
  });
}

export async function putImage(env: ObjectStorageEnv, key: string, bytes: Uint8Array, contentType: string): Promise<void> {
  const response = await signedRequest(env, "PUT", key, bytes, contentType);
  if (!response.ok) throw new Error(`Object storage upload failed (${response.status})`);
}

export async function getImage(env: ObjectStorageEnv, key: string): Promise<Response> {
  return signedRequest(env, "GET", key);
}

export async function deleteImage(env: ObjectStorageEnv, key: string): Promise<void> {
  const response = await signedRequest(env, "DELETE", key);
  if (!response.ok && response.status !== 404) {
    throw new Error(`Object storage delete failed (${response.status})`);
  }
}
