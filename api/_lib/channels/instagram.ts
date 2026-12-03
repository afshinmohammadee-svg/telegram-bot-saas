import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  CanonicalAttachment,
  CanonicalCustomer,
  ChannelAccountRef,
  ChannelAdapter,
  ChannelDeliveryReceipt,
  ChannelSendInput,
} from "./types.js";

export type InstagramWebhookMessage = {
  mid?: string;
  text?: string;
  attachments?: Array<{ type?: string; payload?: { url?: string; sticker_id?: string } }>;
};

export type InstagramWebhookEvent = {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: InstagramWebhookMessage;
};

export type InstagramWebhookPayload = {
  object?: string;
  entry?: Array<{ id?: string; time?: number; messaging?: InstagramWebhookEvent[] }>;
};

export type InstagramCredentials = {
  appSecret?: string;
  pageAccessToken?: string;
  instagramAccountId?: string;
  graphApiVersion?: string;
};

export type InstagramSendTransport = (
  accountId: string,
  accessToken: string,
  version: string,
  payload: Record<string, unknown>,
) => Promise<{ message_id?: string }>;

function signatureMatches(rawBody: string, supplied: string | null | undefined, appSecret: string | undefined): boolean {
  if (!supplied || !appSecret) return false;
  const match = supplied.match(/^sha256=([a-f0-9]{64})$/i);
  if (!match) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const actual = Buffer.from(match[1], "hex");
  return timingSafeEqual(actual, expected);
}

function customerFrom(id: string): CanonicalCustomer {
  return { externalId: id, displayName: "Instagram user", metadata: {} };
}

function attachmentsFrom(message: InstagramWebhookMessage): CanonicalAttachment[] {
  return (message.attachments ?? []).flatMap((attachment) => {
    const url = attachment.payload?.url;
    const type = attachment.type;
    if (!url || !type) return [];
    const kind = type === "image" ? "image" : type === "video" ? "video" : type === "audio" ? "audio" : "file";
    return [{ kind, metadata: { url, providerType: type, stickerId: attachment.payload?.sticker_id } }];
  });
}

export function normalizeInstagramWebhook(payload: InstagramWebhookPayload, account: ChannelAccountRef) {
  if (payload.object !== "instagram") return [];
  const events = [];
  for (const entry of payload.entry ?? []) {
    for (const item of entry.messaging ?? []) {
      const senderId = item.sender?.id;
      const recipientId = item.recipient?.id;
      const message = item.message;
      if (!senderId || !recipientId || !message || senderId === account.externalAccountId) continue;
      const timestamp = item.timestamp ?? entry.time ?? Date.now();
      events.push({
        kind: "message" as const,
        channel: "instagram" as const,
        accountId: account.id,
        externalAccountId: recipientId,
        externalConversationId: senderId,
        externalMessageId: message.mid ?? `ig:${senderId}:${timestamp}`,
        customer: customerFrom(senderId),
        text: message.text ?? "",
        attachments: attachmentsFrom(message),
        occurredAt: new Date(timestamp).toISOString(),
        metadata: { entryId: entry.id },
        rawPayload: item,
      });
    }
  }
  return events;
}

export function createInstagramAdapter(send: InstagramSendTransport): ChannelAdapter<InstagramWebhookPayload, InstagramCredentials> {
  return {
    channel: "instagram",
    capabilities: {
      directMessages: true,
      comments: false,
      inboundMedia: true,
      outboundMedia: false,
      replyToMessages: false,
      typingIndicators: false,
      readReceipts: false,
    },
    async verifyWebhook(input, credentials) {
      return signatureMatches(input.rawBody, input.headers.get("x-hub-signature-256"), credentials.appSecret);
    },
    normalizeWebhook: normalizeInstagramWebhook,
    async sendMessage(credentials, input: ChannelSendInput): Promise<ChannelDeliveryReceipt> {
      if (!credentials.pageAccessToken || !credentials.instagramAccountId) {
        throw new Error("Instagram account credentials are required for outbound delivery");
      }
      if (input.attachments?.length) throw new Error("Instagram media delivery is not implemented by this adapter yet");
      if (!input.text?.trim()) throw new Error("Message text is required");
      const version = credentials.graphApiVersion ?? "v25.0";
      const result = await send(credentials.instagramAccountId, credentials.pageAccessToken, version, {
        recipient: { id: input.externalConversationId },
        message: { text: input.text },
      });
      if (!result.message_id) throw new Error("Instagram Graph API did not return a message id");
      return {
        externalMessageId: result.message_id,
        acceptedAt: new Date().toISOString(),
        metadata: {},
      };
    },
  };
}

export const instagramFetchTransport: InstagramSendTransport = async (accountId, accessToken, version, payload) => {
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(accountId)}/messages?access_token=${encodeURIComponent(accessToken)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json() as { message_id?: string; error?: { message?: string } };
  if (!response.ok) throw new Error(result.error?.message ?? "Instagram message delivery failed");
  return result;
};
