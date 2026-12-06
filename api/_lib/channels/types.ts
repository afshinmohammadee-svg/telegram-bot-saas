export type ChannelKind = "telegram" | "instagram" | "bale";

export type ChannelCapabilities = {
  directMessages: boolean;
  comments: boolean;
  inboundMedia: boolean;
  outboundMedia: boolean;
  replyToMessages: boolean;
  typingIndicators: boolean;
  readReceipts: boolean;
};

export type ChannelAccountRef = {
  id: string;
  externalAccountId: string;
};

export type CanonicalCustomer = {
  externalId: string;
  username?: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  languageCode?: string;
  avatarUrl?: string;
  metadata: Record<string, unknown>;
};

export type CanonicalAttachment = {
  kind: "image" | "video" | "audio" | "file" | "sticker";
  providerFileId?: string;
  mimeType?: string;
  fileName?: string;
  metadata: Record<string, unknown>;
};

export type CanonicalInboundMessage = {
  kind: "message";
  channel: ChannelKind;
  accountId: string;
  externalAccountId: string;
  externalConversationId: string;
  externalMessageId: string;
  customer: CanonicalCustomer;
  text: string;
  attachments: CanonicalAttachment[];
  occurredAt: string;
  metadata: Record<string, unknown>;
  rawPayload: unknown;
};

export type CanonicalInboundInteraction = {
  kind: "interaction";
  channel: ChannelKind;
  accountId: string;
  externalAccountId: string;
  externalConversationId: string;
  externalEventId: string;
  customer: CanonicalCustomer;
  interactionType: string;
  payload: Record<string, unknown>;
  occurredAt: string;
  metadata: Record<string, unknown>;
  rawPayload: unknown;
};

export type CanonicalInboundEvent = CanonicalInboundMessage | CanonicalInboundInteraction;

export type ChannelSendInput = {
  externalConversationId: string;
  text?: string;
  attachments?: CanonicalAttachment[];
  replyToExternalMessageId?: string;
};

export type ChannelDeliveryReceipt = {
  externalMessageId: string;
  acceptedAt: string;
  metadata: Record<string, unknown>;
};

export interface ChannelAdapter<TWebhookPayload = unknown, TCredentials = unknown> {
  readonly channel: ChannelKind;
  readonly capabilities: ChannelCapabilities;
  verifyWebhook(input: { headers: Headers; rawBody: string }, credentials: TCredentials): Promise<boolean>;
  normalizeWebhook(payload: TWebhookPayload, account: ChannelAccountRef): CanonicalInboundEvent[];
  sendMessage(credentials: TCredentials, input: ChannelSendInput): Promise<ChannelDeliveryReceipt>;
}
