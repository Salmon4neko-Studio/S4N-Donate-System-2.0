import { createHash } from "node:crypto";
import {
  asUntrustedText,
  type ChatBadge,
  type ChatClearPayload,
  type ChatDeletePayload,
  type ChatMessagePayload,
} from "s4n-donate-system-2.0-events";
import { youtubeChannelKey, youtubeMessageId, youtubeUserId } from "./ids.js";

const CONTROL = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

export type YouTubeChatAction =
  | { type: "message"; payload: ChatMessagePayload }
  | { type: "delete"; payload: ChatDeletePayload }
  | { type: "clear"; payload: ChatClearPayload }
  | { type: "ignore" };

/**
 * Map one YouTube live chat resource onto the platform-neutral events.
 * Super Chat, Super Sticker, and membership lines stay chat messages.
 * They never become donation ledger rows.
 * Author avatars are omitted: the event has no avatar field, and badge
 * images are limited to the Twitch CDN by the overlay.
 */
export function mapLiveChatMessage(message: unknown, channelId: string): YouTubeChatAction {
  if (!isRecord(message) || !isRecord(message.snippet)) return { type: "ignore" };
  const snippet = message.snippet;
  const channel = youtubeChannelKey(channelId);
  const type = typeof snippet.type === "string" ? snippet.type : "";

  if (type === "messageDeletedEvent") {
    const details = isRecord(snippet.messageDeletedDetails) ? snippet.messageDeletedDetails : null;
    const deleted = typeof details?.deletedMessageId === "string" ? details.deletedMessageId : "";
    if (deleted === "") return { type: "ignore" };
    return { type: "delete", payload: { platform: "youtube", channel, messageId: youtubeMessageId(deleted) } };
  }

  if (type === "userBannedEvent") {
    const details = isRecord(snippet.userBannedDetails) ? snippet.userBannedDetails : null;
    const banned = isRecord(details?.bannedUserDetails) ? details.bannedUserDetails : null;
    const userId = typeof banned?.channelId === "string" ? youtubeUserId(banned.channelId) : null;
    const payload: ChatClearPayload = { platform: "youtube", channel };
    if (userId !== null) payload.userId = userId;
    if (details?.banType === "temporary" && typeof details.banDurationSeconds === "number") {
      const seconds = Math.floor(details.banDurationSeconds);
      if (seconds > 0 && seconds < 86_400 * 14) payload.durationSeconds = seconds;
    }
    return { type: "clear", payload };
  }

  if (type === "chatEndedEvent") {
    return { type: "clear", payload: { platform: "youtube", channel } };
  }

  const author = isRecord(message.authorDetails) ? message.authorDetails : null;
  const userId = typeof author?.channelId === "string" ? youtubeUserId(author.channelId) : null;
  if (userId === null || author === null) return { type: "ignore" };
  const text = messageText(snippet, type);
  if (text === null) return { type: "ignore" };
  const rawId = typeof message.id === "string" && message.id !== "" ? message.id : stableFallbackId(userId, text, snippet);
  const published = typeof snippet.publishedAt === "string" ? snippet.publishedAt : "";
  const timestamp = Number.isFinite(Date.parse(published)) ? published : new Date(0).toISOString();
  const badges = roleBadges(author);
  const marker = paidMarker(snippet, type);
  if (marker !== null) badges.push(marker);
  const display = visible(typeof author.displayName === "string" ? author.displayName : "", 50);
  const payload: ChatMessagePayload = {
    platform: "youtube",
    channel,
    userId,
    login: "",
    displayName: asUntrustedText(display.length > 0 ? display : "觀眾"),
    color: null,
    badges,
    fragments: [{ type: "text", text: asUntrustedText(text) }],
    text: asUntrustedText(text),
    timestamp,
    messageId: youtubeMessageId(rawId),
    flags: {
      isMod: author.isChatModerator === true,
      isBroadcaster: author.isChatOwner === true,
      isSubscriber: author.isChatSponsor === true,
      isVip: false,
    },
  };
  return { type: "message", payload };
}

function messageText(snippet: Record<string, unknown>, type: string): string | null {
  if (type === "textMessageEvent") return readText(snippet, "textMessageDetails", "messageText", "displayMessage");
  if (type === "superChatEvent") {
    const comment = nestedString(snippet.superChatDetails, "userComment");
    const shown = comment ?? nestedString(snippet, "displayMessage");
    return visible(shown ?? "Super Chat", 500);
  }
  if (type === "superStickerEvent") {
    const shown = nestedString(snippet, "displayMessage");
    return visible(shown && shown !== "" ? shown : "Super Sticker", 500);
  }
  if (
    type === "memberMilestoneChatEvent" ||
    type === "newSponsorEvent" ||
    type === "membershipGiftingEvent" ||
    type === "giftMembershipReceivedEvent"
  ) {
    const shown = nestedString(snippet, "displayMessage") ?? membershipFallback(type);
    return visible(shown, 500);
  }
  return null;
}

function readText(
  snippet: Record<string, unknown>,
  detailsKey: string,
  field: string,
  fallback: string,
): string | null {
  const details = snippet[detailsKey];
  const primary = nestedString(details, field);
  const shown = primary ?? (typeof snippet[fallback] === "string" ? snippet[fallback] : null);
  if (shown === null) return null;
  const text = visible(shown, 500);
  return text.length > 0 ? text : null;
}

function paidMarker(snippet: Record<string, unknown>, type: string): ChatBadge | null {
  if (type === "superChatEvent") {
    return badge("superchat", amountLabel(snippet.superChatDetails, "Super Chat"));
  }
  if (type === "superStickerEvent") {
    return badge("supersticker", amountLabel(snippet.superStickerDetails, "Super Sticker"));
  }
  if (
    type === "memberMilestoneChatEvent" ||
    type === "newSponsorEvent" ||
    type === "membershipGiftingEvent" ||
    type === "giftMembershipReceivedEvent"
  ) {
    return badge("member", "會員");
  }
  return null;
}

function amountLabel(details: unknown, prefix: string): string {
  const amount = nestedString(details, "amountDisplayString");
  return amount !== null && amount !== "" ? `${prefix} ${amount}` : prefix;
}

function membershipFallback(type: string): string {
  if (type === "membershipGiftingEvent") return "贈送會員";
  if (type === "giftMembershipReceivedEvent") return "收到贈送會員";
  if (type === "newSponsorEvent") return "新會員";
  return "會員訊息";
}

function roleBadges(author: Record<string, unknown>): ChatBadge[] {
  const badges: ChatBadge[] = [];
  if (author.isChatOwner === true) badges.push(badge("broadcaster", "擁有者"));
  if (author.isChatModerator === true) badges.push(badge("moderator", "管理員"));
  if (author.isChatSponsor === true) badges.push(badge("subscriber", "會員"));
  if (author.isVerified === true) badges.push(badge("verified", "已驗證"));
  return badges;
}

function badge(setId: string, title: string): ChatBadge {
  return { setId, version: "1", title: asUntrustedText(visible(title, 40)) };
}

function nestedString(value: unknown, key: string): string | null {
  if (!isRecord(value)) return null;
  const item = value[key];
  return typeof item === "string" ? item : null;
}

function visible(value: string, max: number): string {
  return value.replace(CONTROL, "").slice(0, max);
}

function stableFallbackId(userId: string, text: string, snippet: Record<string, unknown>): string {
  const published = typeof snippet.publishedAt === "string" ? snippet.publishedAt : "";
  return createHash("sha256").update(`${userId}\n${published}\n${text}`).digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
