export { acceptEventId, nextCursor } from "./dedupe.js";

export { asUntrustedText } from "./untrusted.js";
export type { UntrustedText } from "./untrusted.js";

export { S4N_EVENT_NAMES, eventCatalogIsExhaustive } from "./catalog.js";

export { CORE_PAYMENT_EVENTS, PLUGIN_CHANGE_ACTIONS, TWITCH_ALERT_KINDS } from "./events.js";

export type {
  AnyS4nEvent,
  ChatBadge,
  ChatClearPayload,
  ChatDeletePayload,
  ChatDonationEmbed,
  ChatEmoteFragment,
  ChatFragment,
  ChatMessageFlags,
  ChatMessagePayload,
  ChatMessagePlatform,
  ChatPlatform,
  ChatTextFragment,
  CorePaymentEventName,
  DonationCreatedPayload,
  DonationFailedPayload,
  DonationSucceededPayload,
  DonationTestPayload,
  GoalUpdatedPayload,
  MediaNowPlayingPayload,
  PluginChangeAction,
  TwitchAlertKind,
  TwitchAlertPayload,
  PluginChangedPayload,
  PluginEmittableEventName,
  S4nEvent,
  S4nEventMap,
  S4nEventName,
  TtsRequestPayload,
} from "./events.js";
