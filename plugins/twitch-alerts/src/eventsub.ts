import { asUntrustedText, type TwitchAlertPayload } from "s4n-donate-system-2.0-events";
import { alertEnabled, visible, type TwitchAlertAppearance } from "./template.js";

export const EVENTSUB_URL = "wss://eventsub.wss.twitch.tv/ws";

export const EVENTSUB_TYPES = [
  "channel.subscribe",
  "channel.subscription.message",
  "channel.subscription.gift",
  "channel.cheer",
] as const;

export type EventSubType = (typeof EVENTSUB_TYPES)[number];

export interface EventSubState {
  sessionId: string | null;
  keepaliveTimeoutSeconds: number;
  lastMessageAt: number;
  reconnectUrl: string | null;
  status: "idle" | "live" | "reconnect" | "revoked";
}

export type EventSubAction = "none" | "subscribe" | "reconnect" | "revoked";

export interface EventSubReduction {
  state: EventSubState;
  action: EventSubAction;
  alerts: TwitchAlertPayload[];
}

export function initialEventSubState(): EventSubState {
  return {
    sessionId: null,
    keepaliveTimeoutSeconds: 10,
    lastMessageAt: 0,
    reconnectUrl: null,
    status: "idle",
  };
}

/** Twitch says to reconnect if no message arrives within the keepalive window. */
export function keepaliveExpired(state: EventSubState, now: number): boolean {
  if (state.status !== "live" || state.lastMessageAt <= 0) return false;
  return now - state.lastMessageAt > (state.keepaliveTimeoutSeconds + 2) * 1000;
}

export function reduceEventSub(
  state: EventSubState,
  message: unknown,
  now: number,
  settings: TwitchAlertAppearance,
): EventSubReduction {
  const metadata = isRecord(message) && isRecord(message.metadata) ? message.metadata : null;
  const payload = isRecord(message) && isRecord(message.payload) ? message.payload : null;
  const type = typeof metadata?.message_type === "string" ? metadata.message_type : "";
  const next = { ...state, lastMessageAt: now, reconnectUrl: null };

  if (type === "session_welcome") {
    const session = payload !== null && isRecord(payload.session) ? payload.session : null;
    const sessionId = typeof session?.id === "string" ? session.id : null;
    const timeout = typeof session?.keepalive_timeout_seconds === "number" ? session.keepalive_timeout_seconds : 10;
    return {
      state: {
        sessionId,
        keepaliveTimeoutSeconds: clampTimeout(timeout),
        lastMessageAt: now,
        reconnectUrl: null,
        status: "live",
      },
      action: state.status === "reconnect" ? "none" : "subscribe",
      alerts: [],
    };
  }

  if (type === "session_keepalive") {
    return { state: { ...next, status: state.status === "idle" ? "live" : state.status }, action: "none", alerts: [] };
  }

  if (type === "session_reconnect") {
    const session = payload !== null && isRecord(payload.session) ? payload.session : null;
    const reconnectUrl = typeof session?.reconnect_url === "string" ? session.reconnect_url : null;
    return {
      state: {
        ...next,
        status: "reconnect",
        reconnectUrl,
        sessionId: typeof session?.id === "string" ? session.id : state.sessionId,
      },
      action: reconnectUrl !== null && reconnectUrl.startsWith("wss://") ? "reconnect" : "none",
      alerts: [],
    };
  }

  if (type === "revocation") {
    return { state: { ...next, status: "revoked", sessionId: null }, action: "revoked", alerts: [] };
  }

  if (type === "notification") {
    const subscription = payload !== null && isRecord(payload.subscription) ? payload.subscription : null;
    const event = payload !== null && isRecord(payload.event) ? payload.event : null;
    const name = typeof metadata?.subscription_type === "string"
      ? metadata.subscription_type
      : typeof subscription?.type === "string"
        ? subscription.type
        : "";
    const alert = event === null ? null : mapTwitchEvent(name, event, settings);
    return { state: { ...next, status: "live" }, action: "none", alerts: alert === null ? [] : [alert] };
  }

  return { state, action: "none", alerts: [] };
}

/**
 * Gifted subscriptions also emit `channel.subscribe` with `is_gift`.
 * Those are skipped so a gift burst does not stack one alert per recipient.
 */
export function mapTwitchEvent(
  type: string,
  event: Record<string, unknown>,
  settings: TwitchAlertAppearance,
): TwitchAlertPayload | null {
  if (type === "channel.subscribe") {
    if (event.is_gift === true) return null;
    if (!alertEnabled("subscribe", settings)) return null;
    return alert("subscribe", event, { months: null, count: null, bits: null, message: "" });
  }
  if (type === "channel.subscription.message") {
    if (!alertEnabled("resub", settings)) return null;
    const months = intField(event.cumulative_months) ?? intField(event.duration_months);
    const message = messageText(event.message);
    return alert("resub", event, { months, count: null, bits: null, message });
  }
  if (type === "channel.subscription.gift") {
    if (!alertEnabled("gift", settings)) return null;
    const count = intField(event.total);
    if (count === null || count < 1) return null;
    return alert("gift", event, { months: null, count, bits: null, message: "" });
  }
  if (type === "channel.cheer") {
    if (!alertEnabled("cheer", settings)) return null;
    const bits = intField(event.bits);
    if (bits === null || bits < settings.minBits) return null;
    return alert("cheer", event, { months: null, count: null, bits, message: messageText(event.message) });
  }
  return null;
}

function alert(
  kind: TwitchAlertPayload["kind"],
  event: Record<string, unknown>,
  extra: { months: number | null; count: number | null; bits: number | null; message: string },
): TwitchAlertPayload {
  const anonymous = event.is_anonymous === true || (typeof event.user_name !== "string" && typeof event.user_login !== "string");
  const rawName = typeof event.user_name === "string" && event.user_name.trim() !== ""
    ? event.user_name
    : typeof event.user_login === "string"
      ? event.user_login
      : "";
  const tier = typeof event.tier === "string" ? visible(event.tier, 16) : "";
  return {
    kind,
    name: asUntrustedText(anonymous || rawName.trim() === "" ? "匿名" : visible(rawName, 40)),
    months: extra.months,
    tier,
    count: extra.count,
    bits: extra.bits,
    message: asUntrustedText(visible(extra.message, 200)),
    test: false,
  };
}

function messageText(value: unknown): string {
  if (typeof value === "string") return value;
  if (isRecord(value) && typeof value.text === "string") return value.text;
  return "";
}

function intField(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const parsed = Math.floor(value);
  if (parsed < 0 || parsed > 1_000_000_000) return null;
  return parsed;
}

function clampTimeout(value: number): number {
  if (!Number.isFinite(value)) return 10;
  return Math.min(600, Math.max(1, Math.round(value)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
