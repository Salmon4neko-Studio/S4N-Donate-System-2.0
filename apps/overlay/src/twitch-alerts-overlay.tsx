import { useEffect, useRef, useState, type CSSProperties } from "react";
import { alertExitHoldMs } from "s4n-donate-system-2.0-plugin-alerts";
import {
  parseTwitchAlertAppearance,
  renderTwitchAlertCopy,
  tierLabel,
  type TwitchAlertAppearance,
} from "s4n-donate-system-2.0-plugin-twitch-alerts";
import type { TwitchAlertKind } from "s4n-donate-system-2.0-events";
import { apiOrigin, overlayHttpUrl, overlaySocketUrl } from "./api-origin";
import { noteEvent, readCursor, readSeen } from "./cursor";
import { overlayStatusLine } from "./status";

const PLUGIN_ID = "official.twitch-alerts";
type Connection = "connecting" | "open" | "reconnecting" | "denied";

interface TwitchCard {
  id: string;
  kind: TwitchAlertKind;
  title: string;
  body: string;
  test: boolean;
}

const KIND_LABEL: Record<TwitchAlertKind, string> = {
  subscribe: "訂閱",
  resub: "續訂",
  gift: "贈訂",
  cheer: "小奇點",
};

export function TwitchAlertsOverlay({
  token,
  preview,
}: {
  token: string;
  transparent: boolean;
  preview: boolean;
}) {
  const [connection, setConnection] = useState<Connection>(token === "" ? "denied" : "connecting");
  const [card, setCard] = useState<TwitchCard | null>(null);
  const [phase, setPhase] = useState<"in" | "out">("in");
  const [appearance, setAppearance] = useState<TwitchAlertAppearance>(() => parseTwitchAlertAppearance({}));
  const [reducedMotion, setReducedMotion] = useState(false);
  const queueRef = useRef<TwitchCard[]>([]);
  const appearanceRef = useRef(appearance);
  appearanceRef.current = appearance;
  const statusLine = overlayStatusLine({ preview, kind: "twitch-alerts", connection, idle: card === null });

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReducedMotion(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (token === "") return;
    let socket: WebSocket | null = null;
    let timer = 0;
    let closed = false;
    let seen = readSeen(PLUGIN_ID);
    let cursor = readCursor(PLUGIN_ID);

    const connect = () => {
      setConnection((current) => (current === "connecting" ? "connecting" : "reconnecting"));
      socket = new WebSocket(socketUrl(token, cursor));
      socket.addEventListener("open", () => setConnection("open"));
      socket.addEventListener("message", (message) => {
        if (typeof message.data !== "string") return;
        const next = readSocketMessage(message.data, appearanceRef.current);
        if (next.kind === "settings") {
          setAppearance(parseTwitchAlertAppearance(next.settings));
          if (next.sequence !== null) {
            const noted = noteEvent(PLUGIN_ID, seen, "", next.sequence, cursor);
            cursor = noted.cursor;
          }
          return;
        }
        if (next.kind === "alert") {
          const noted = noteEvent(PLUGIN_ID, seen, next.card.id, next.sequence, cursor);
          seen = noted.seen;
          cursor = noted.cursor;
          if (noted.fresh) enqueue(next.card);
        }
      });
      socket.addEventListener("close", (event) => {
        if (closed) return;
        if (event.code === 4001) {
          setConnection("denied");
          return;
        }
        setConnection("reconnecting");
        timer = window.setTimeout(connect, 3000);
      });
    };

    connect();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [token]);

  function enqueue(next: TwitchCard) {
    setCard((current) => {
      if (current === null && queueRef.current.length === 0) return next;
      if (queueRef.current.length >= 50) queueRef.current.shift();
      queueRef.current.push(next);
      return current;
    });
  }

  useEffect(() => {
    if (card === null || appearance.soundFile === "" || token === "") return;
    const audio = new Audio(soundUrl(token));
    audio.volume = appearance.volume / 100;
    void audio.play().catch(() => undefined);
    return () => {
      audio.pause();
    };
  }, [card, appearance.soundFile, appearance.volume, token]);

  useEffect(() => {
    if (card === null) return;
    setPhase("in");
    const timer = window.setTimeout(() => setPhase("out"), appearance.durationMs);
    return () => window.clearTimeout(timer);
  }, [card, appearance.durationMs]);

  useEffect(() => {
    if (card === null || phase !== "out") return;
    const timer = window.setTimeout(() => {
      setPhase("in");
      setCard(queueRef.current.shift() ?? null);
    }, alertExitHoldMs(reducedMotion));
    return () => window.clearTimeout(timer);
  }, [card, phase, reducedMotion]);

  const motion = phase === "out" ? appearance.exitAnimation : appearance.enterAnimation;

  return (
    <div className="alert-layer">
      {statusLine ? (
        <p className="overlay-hint" role="status">
          {statusLine}
        </p>
      ) : null}
      {card ? (
        <article
          className={`s4n-alert-card s4n-${phase === "out" ? "exit" : "enter"}-${motion}`}
          style={alertStyle(appearance)}
          aria-live="polite"
        >
          <p className="s4n-alert-kicker">{card.test ? "測試" : KIND_LABEL[card.kind]}</p>
          {card.title ? <h2 className="s4n-alert-title">{card.title}</h2> : null}
          {card.body ? <p className="s4n-alert-body">{card.body}</p> : null}
        </article>
      ) : null}
    </div>
  );
}

function alertStyle(appearance: TwitchAlertAppearance): CSSProperties {
  return {
    "--s4n-alert-primary": appearance.primaryColor,
    "--s4n-alert-secondary": appearance.secondaryColor,
    "--s4n-alert-title": appearance.titleColor,
    "--s4n-alert-body": appearance.bodyColor,
  } as CSSProperties;
}

function soundUrl(token: string): string {
  return overlayHttpUrl(apiOrigin(), "/api/overlay/twitch-alerts/sound", { token });
}

function socketUrl(token: string, since: string | null): string {
  return overlaySocketUrl(apiOrigin(), {
    token,
    plugin: PLUGIN_ID,
    ...(since !== null ? { since } : {}),
  });
}

function readSocketMessage(
  raw: string,
  appearance: TwitchAlertAppearance,
):
  | { kind: "settings"; settings: Record<string, unknown>; sequence: string | null }
  | { kind: "alert"; card: TwitchCard; sequence: string | null }
  | { kind: "ignore" } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { kind: "ignore" };
  }
  if (!isRecord(parsed)) return { kind: "ignore" };
  if (parsed.channel === "system") {
    return {
      kind: "settings",
      settings: isRecord(parsed.settings) ? parsed.settings : {},
      sequence: typeof parsed.sequence === "string" ? parsed.sequence : null,
    };
  }
  if (parsed.channel !== "event" || !isRecord(parsed.event)) return { kind: "ignore" };
  const event = parsed.event;
  if (event.type !== "s4n.twitch.alert" || typeof event.id !== "string" || !isRecord(event.payload)) {
    return { kind: "ignore" };
  }
  const card = readCard(event.id, event.payload, appearance);
  if (card === null) return { kind: "ignore" };
  return { kind: "alert", card, sequence: typeof event.sequence === "string" ? event.sequence : null };
}

function readCard(id: string, payload: Record<string, unknown>, appearance: TwitchAlertAppearance): TwitchCard | null {
  const kind = payload.kind;
  if (!isKind(kind)) return null;
  if (typeof payload.name !== "string") return null;
  const alert = {
    kind,
    name: payload.name,
    months: typeof payload.months === "number" ? payload.months : null,
    tier: typeof payload.tier === "string" ? payload.tier : "",
    count: typeof payload.count === "number" ? payload.count : null,
    bits: typeof payload.bits === "number" ? payload.bits : null,
    message: typeof payload.message === "string" ? payload.message : "",
  };
  const copy = renderTwitchAlertCopy(alert, appearance);
  if (copy.title === "" && alert.message === "") return null;
  return { id, kind, title: copy.title || tierLabel(alert.tier), body: copy.body, test: payload.test === true };
}

function isKind(value: unknown): value is TwitchAlertKind {
  return value === "subscribe" || value === "resub" || value === "gift" || value === "cheer";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
