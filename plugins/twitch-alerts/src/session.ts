import {
  EVENTSUB_URL,
  initialEventSubState,
  keepaliveExpired,
  reduceEventSub,
  type EventSubState,
} from "./eventsub.js";
import type { TwitchAlertAppearance } from "./template.js";
import type { TwitchAlertPayload } from "s4n-donate-system-2.0-events";

export interface EventSubSocket {
  close(): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "close", listener: () => void): void;
}

export function createEventSubSession(options: {
  connect?: (url: string) => EventSubSocket;
  now?: () => number;
  settings: () => TwitchAlertAppearance;
  onAlerts: (alerts: readonly TwitchAlertPayload[]) => void;
  onSubscribe: (sessionId: string) => void;
  onRevoked: () => void;
}): { start(): void; stop(): void } {
  const connect = options.connect ?? connectWebSocket;
  const now = options.now ?? Date.now;
  let state: EventSubState = initialEventSubState();
  let active: EventSubSocket | null = null;
  let pending: EventSubSocket | null = null;
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  function open(url: string, reconnecting: boolean): void {
    const socket = connect(url);
    if (reconnecting) pending = socket;
    else active = socket;
    socket.addEventListener("message", (event) => {
      if (stopped) return;
      if (socket !== active && socket !== pending) return;
      const raw = typeof event.data === "string" ? event.data : "";
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch {
        return;
      }
      const before = state.status;
      const reduction = reduceEventSub(state, parsed, now(), options.settings());
      state = reduction.state;
      if (reduction.alerts.length > 0) options.onAlerts(reduction.alerts);
      if (reduction.action === "subscribe" && state.sessionId !== null) options.onSubscribe(state.sessionId);
      if (reduction.action === "revoked") options.onRevoked();
      if (reduction.action === "reconnect" && state.reconnectUrl !== null) open(state.reconnectUrl, true);
      if (reconnecting && before === "reconnect" && state.status === "live" && socket === pending) {
        active?.close();
        active = socket;
        pending = null;
      }
    });
    socket.addEventListener("close", () => {
      if (stopped || socket !== active || pending !== null) return;
      state = initialEventSubState();
      windowedReconnect();
    });
  }

  function windowedReconnect(): void {
    if (stopped) return;
    active = null;
    open(EVENTSUB_URL, false);
  }

  return {
    start() {
      if (active !== null || stopped) return;
      stopped = false;
      open(EVENTSUB_URL, false);
      timer = setInterval(() => {
        if (stopped || !keepaliveExpired(state, now())) return;
        state = initialEventSubState();
        active?.close();
        pending?.close();
        pending = null;
        open(EVENTSUB_URL, false);
      }, 1_000);
      unrefTimer(timer);
    },
    stop() {
      stopped = true;
      if (timer !== null) clearInterval(timer);
      timer = null;
      active?.close();
      pending?.close();
      active = null;
      pending = null;
      state = initialEventSubState();
    },
  };
}

function unrefTimer(timer: ReturnType<typeof setInterval>): void {
  const candidate = timer as { unref?: () => void };
  candidate.unref?.();
}

function connectWebSocket(url: string): EventSubSocket {
  return new WebSocket(url);
}
