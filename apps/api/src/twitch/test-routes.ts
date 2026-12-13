import type { Hono, MiddlewareHandler } from "hono";
import { asUntrustedText, type TwitchAlertKind, type TwitchAlertPayload } from "s4n-donate-system-2.0-events";
import { TWITCH_ALERTS_PLUGIN_ID } from "s4n-donate-system-2.0-plugin-twitch-alerts";
import type { SessionEnv } from "../auth/session.js";
import { isRecord, readJson } from "../http.js";
import type { InstallationStore } from "../plugins/installations.js";
import type { MarketplaceService } from "../plugins/marketplace/service.js";
import type { CoreBus } from "../realtime/bus.js";

const KINDS = new Set<TwitchAlertKind>(["subscribe", "resub", "gift", "cheer"]);

/**
 * Dashboard preview. Published on the overlay bus only.
 * The donation ledger is not touched.
 */
export function registerTwitchAlertTestRoutes(
  app: Hono<SessionEnv>,
  deps: {
    session: MiddlewareHandler<SessionEnv>;
    guard: MiddlewareHandler<SessionEnv>;
    bus: CoreBus;
    installations: InstallationStore;
    marketplace: MarketplaceService;
  },
): void {
  app.post("/api/plugins/official.twitch-alerts/test", deps.session, deps.guard, async (c) => {
    const body = await readJson(c.req.raw);
    if (!body.ok || !isRecord(body.value) || typeof body.value.kind !== "string" || !KINDS.has(body.value.kind as TwitchAlertKind)) {
      return c.json({ error: "invalid_alert" }, 422);
    }
    try {
      await deps.marketplace.ready();
      const record = await deps.installations.get(TWITCH_ALERTS_PLUGIN_ID);
      if (record?.installed !== true) return c.json({ error: "not_installed" }, 409);
    } catch {
      return c.json({ error: "plugins_unavailable" }, 503);
    }
    const kind = body.value.kind as TwitchAlertKind;
    const payload = sample(kind);
    try {
      await deps.bus.publish("s4n.twitch.alert", payload);
    } catch {
      return c.json({ error: "alert_unavailable" }, 503);
    }
    return c.json({ test: true, kind });
  });
}

function sample(kind: TwitchAlertKind): TwitchAlertPayload {
  const base = {
    name: asUntrustedText("測試觀眾"),
    months: null,
    tier: "1000",
    count: null,
    bits: null,
    message: asUntrustedText(""),
    test: true as const,
  };
  if (kind === "resub") {
    return { ...base, kind, months: 6, tier: "2000", message: asUntrustedText("測試訊息") };
  }
  if (kind === "gift") return { ...base, kind, count: 5 };
  if (kind === "cheer") return { ...base, kind, tier: "", bits: 100, message: asUntrustedText("測試歡呼") };
  return { ...base, kind: "subscribe" };
}
