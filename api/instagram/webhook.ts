import type { ApiRequest, ApiResponse } from "../_lib/server.js";
import { db, decryptToken, json, sha256 } from "../_lib/server.js";
import { createInstagramAdapter, instagramFetchTransport, type InstagramCredentials, type InstagramWebhookPayload } from "../_lib/channels/instagram.js";
import { persistCanonicalInboundMessage } from "../_lib/channels/persist.js";

const instagram = createInstagramAdapter(instagramFetchTransport);

function queryValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function requestHeaders(req: ApiRequest): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) headers.set(key, value.join(", "));
    else if (typeof value === "string") headers.set(key, value);
  }
  return headers;
}

function credentialsFrom(ciphertext: string): InstagramCredentials {
  const parsed = JSON.parse(decryptToken(ciphertext)) as InstagramCredentials;
  if (!parsed || typeof parsed !== "object") throw new Error("Invalid encrypted Instagram credentials");
  return parsed;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method === "GET") {
      const mode = queryValue(req.query["hub.mode"]);
      const verifyToken = queryValue(req.query["hub.verify_token"]);
      const challenge = queryValue(req.query["hub.challenge"]);
      const accountId = queryValue(req.query["hub.account_id"]);
      if (mode !== "subscribe" || !verifyToken || !challenge || !accountId) {
        return json(res, 400, { error: "Invalid Instagram webhook verification request" });
      }
      const account = await db.query(
        `SELECT webhook_secret_hash FROM channel_accounts
          WHERE channel='instagram' AND external_account_id=$1 AND status='active'
          LIMIT 1`,
        [accountId],
      );
      if (!account.rows[0]?.webhook_secret_hash || account.rows[0].webhook_secret_hash !== sha256(verifyToken)) {
        return json(res, 403, { error: "Instagram webhook verification failed" });
      }
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.end(challenge);
    }

    if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
    const rawBody = req.rawBody;
    if (typeof rawBody !== "string" || !rawBody) return json(res, 400, { error: "Original request body is required for signature verification" });
    const payload = (req.body && typeof req.body === "object" ? req.body : {}) as InstagramWebhookPayload;
    if (payload.object !== "instagram" || !payload.entry?.length) return json(res, 200, { ok: true, ignored: true });

    const accountId = String(payload.entry[0].id ?? "");
    if (!accountId) return json(res, 400, { error: "Instagram account id is missing" });
    const result = await db.query(
      `SELECT id,credentials_ciphertext,webhook_secret_hash
         FROM channel_accounts
        WHERE channel='instagram' AND external_account_id=$1 AND status='active'
        LIMIT 1`,
      [accountId],
    );
    const account = result.rows[0];
    if (!account) return json(res, 404, { error: "Instagram channel account not found" });
    const credentials = credentialsFrom(account.credentials_ciphertext);
    if (!await instagram.verifyWebhook({ headers: requestHeaders(req), rawBody }, credentials)) {
      return json(res, 403, { error: "Invalid Instagram webhook signature" });
    }

    const events = instagram.normalizeWebhook(payload, {
      id: account.id,
      externalAccountId: accountId,
    });
    let persisted = 0;
    for (const event of events) {
      if (event.kind !== "message") continue;
      const outcome = await persistCanonicalInboundMessage(db.connect, event);
      if (outcome.inserted) persisted += 1;
    }
    return json(res, 200, { ok: true, received: events.length, persisted });
  } catch (error) {
    console.error("instagram_webhook_error", error instanceof Error ? error.message : "unknown error");
    return json(res, 500, { error: "Instagram webhook processing failed" });
  }
}
