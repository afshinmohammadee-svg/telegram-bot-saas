import { createHash, timingSafeEqual } from "node:crypto";
import type {
  CanonicalAttachment,
  CanonicalCustomer,
  ChannelAccountRef,
  ChannelAdapter,
  ChannelDeliveryReceipt,
  ChannelSendInput,
} from "./types.js";

export type TelegramUser = {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
};

export type TelegramFile = {
  file_id: string;
  file_size?: number;
  file_name?: string;
  mime_type?: string;
  width?: number;
  height?: number;
  duration?: number;
};

export type TelegramMessage = {
  message_id: number;
  date: number;
  chat: { id: number; type: string };
  from?: TelegramUser;
  text?: string;
  caption?: string;
  photo?: TelegramFile[];
  document?: TelegramFile;
  video?: TelegramFile;
  voice?: TelegramFile;
  audio?: TelegramFile;
  sticker?: TelegramFile;
  reply_to_message?: { message_id: number };
};

export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
  callback_query?: {
    id: string;
    data?: string;
    from: TelegramUser;
    message?: TelegramMessage;
  };
};

export type TelegramCredentials = {
  botToken?: string;
  webhookSecretHash?: string;
};

export type TelegramSendTransport = (
  token: string,
  method: string,
  payload: Record<string, unknown>,
) => Promise<{ message_id: number; date?: number }>;

export function verifyTelegramWebhookSecret(supplied: string | null | undefined, expectedHash: string | null | undefined): boolean {
  if (!supplied || !expectedHash || !/^[a-f0-9]{64}$/i.test(expectedHash)) return false;
  const actual = createHash("sha256").update(supplied).digest();
  const expected = Buffer.from(expectedHash, "hex");
  return timingSafeEqual(actual, expected);
}

function customerFrom(user: TelegramUser): CanonicalCustomer {
  const displayName = [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username || String(user.id);
  return {
    externalId: String(user.id),
    username: user.username,
    displayName,
    firstName: user.first_name,
    lastName: user.last_name,
    languageCode: user.language_code,
    metadata: { isBot: user.is_bot === true },
  };
}

function attachmentsFrom(message: TelegramMessage): CanonicalAttachment[] {
  const attachments: CanonicalAttachment[] = [];
  const photo = message.photo && message.photo.length ? message.photo[message.photo.length - 1] : undefined;
  if (photo) attachments.push({ kind: "image", providerFileId: photo.file_id, metadata: { width: photo.width, height: photo.height, fileSize: photo.file_size } });
  if (message.video) attachments.push({ kind: "video", providerFileId: message.video.file_id, mimeType: message.video.mime_type, metadata: { duration: message.video.duration, fileSize: message.video.file_size } });
  if (message.voice) attachments.push({ kind: "audio", providerFileId: message.voice.file_id, mimeType: message.voice.mime_type, metadata: { duration: message.voice.duration, fileSize: message.voice.file_size, voice: true } });
  if (message.audio) attachments.push({ kind: "audio", providerFileId: message.audio.file_id, mimeType: message.audio.mime_type, fileName: message.audio.file_name, metadata: { duration: message.audio.duration, fileSize: message.audio.file_size } });
  if (message.document) attachments.push({ kind: "file", providerFileId: message.document.file_id, mimeType: message.document.mime_type, fileName: message.document.file_name, metadata: { fileSize: message.document.file_size } });
  if (message.sticker) attachments.push({ kind: "sticker", providerFileId: message.sticker.file_id, metadata: { width: message.sticker.width, height: message.sticker.height, fileSize: message.sticker.file_size } });
  return attachments;
}

export function normalizeTelegramUpdate(payload: TelegramUpdate, account: ChannelAccountRef) {
  const events = [];
  const message = payload.message ?? payload.edited_message;
  if (message?.from && message.chat.type === "private" && !message.from.is_bot) {
    events.push({
      kind: "message" as const,
      channel: "telegram" as const,
      accountId: account.id,
      externalAccountId: account.externalAccountId,
      externalConversationId: String(message.chat.id),
      externalMessageId: String(message.message_id),
      customer: customerFrom(message.from),
      text: message.text ?? message.caption ?? "",
      attachments: attachmentsFrom(message),
      occurredAt: new Date(message.date * 1000).toISOString(),
      metadata: {
        updateId: payload.update_id,
        edited: Boolean(payload.edited_message),
        replyToExternalMessageId: message.reply_to_message ? String(message.reply_to_message.message_id) : undefined,
      },
      rawPayload: payload,
    });
  }

  const callback = payload.callback_query;
  if (callback?.message) {
    events.push({
      kind: "interaction" as const,
      channel: "telegram" as const,
      accountId: account.id,
      externalAccountId: account.externalAccountId,
      externalConversationId: String(callback.message.chat.id),
      externalEventId: callback.id,
      customer: customerFrom(callback.from),
      interactionType: "callback_query",
      payload: { data: callback.data ?? "", messageId: callback.message.message_id },
      occurredAt: new Date(callback.message.date * 1000).toISOString(),
      metadata: { updateId: payload.update_id },
      rawPayload: payload,
    });
  }
  return events;
}

export function createTelegramAdapter(send: TelegramSendTransport): ChannelAdapter<TelegramUpdate, TelegramCredentials> {
  return {
    channel: "telegram",
    capabilities: {
      directMessages: true,
      comments: false,
      inboundMedia: true,
      outboundMedia: false,
      replyToMessages: true,
      typingIndicators: true,
      readReceipts: false,
    },
    async verifyWebhook(input, credentials) {
      return verifyTelegramWebhookSecret(
        input.headers.get("x-telegram-bot-api-secret-token"),
        credentials.webhookSecretHash,
      );
    },
    normalizeWebhook: normalizeTelegramUpdate,
    async sendMessage(credentials, input: ChannelSendInput): Promise<ChannelDeliveryReceipt> {
      if (!credentials.botToken) throw new Error("Telegram bot token is required for outbound delivery");
      if (input.attachments?.length) throw new Error("Telegram media delivery is not implemented by this adapter yet");
      if (!input.text?.trim()) throw new Error("Message text is required");
      const result = await send(credentials.botToken, "sendMessage", {
        chat_id: Number(input.externalConversationId),
        text: input.text,
        ...(input.replyToExternalMessageId ? { reply_to_message_id: Number(input.replyToExternalMessageId) } : {}),
      });
      return {
        externalMessageId: String(result.message_id),
        acceptedAt: new Date((result.date ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
        metadata: {},
      };
    },
  };
}
