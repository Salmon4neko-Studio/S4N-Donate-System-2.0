import type { TwitchAlertPayload } from "s4n-donate-system-2.0-events";
import {
  EVENTSUB_TYPES,
  createEventSubSession,
  parseTwitchAlertAppearance,
  TWITCH_ALERTS_PLUGIN_ID,
  type TwitchAlertAppearance,
  DEFAULT_TWITCH_ALERT_APPEARANCE,
} from "s4n-donate-system-2.0-plugin-twitch-alerts";
import type { InstallationStore } from "../plugins/installations.js";
import type { SecretStore } from "../plugins/settings.js";
import type { PaymentProviderStore } from "../payments/provider-store.js";
import type { CoreBus } from "../realtime/bus.js";
import { readOAuthBundle, writeOAuthBundle, type OAuthBundle } from "../oauth/accounts.js";
import { refreshTwitchAccess, validateTwitchToken } from "../oauth/twitch-user.js";
import { ensureTwitchAppCredentials, readTwitchAppCredentials } from "../platforms/twitch-credentials.js";
import { writeTwitchAlertsPhase } from "./phase.js";

const VALIDATE_EVERY_MS = 60 * 60 * 1000;

export function createTwitchAlertsHost(deps: {
  installations: InstallationStore;
  secrets: SecretStore;
  providerStore: PaymentProviderStore;
  masterKey: Buffer;
  bus: CoreBus;
  fetchImpl?: typeof fetch;
}): { sync(): Promise<void>; stop(): void } {
  const fetchImpl = deps.fetchImpl ?? fetch;
  let session: ReturnType<typeof createEventSubSession> | null = null;
  let appearance: TwitchAlertAppearance = DEFAULT_TWITCH_ALERT_APPEARANCE;

  async function publish(alerts: readonly TwitchAlertPayload[]): Promise<void> {
    for (const alert of alerts) {
      if (!passes(alert, appearance)) continue;
      try {
        await deps.bus.publish("s4n.twitch.alert", alert);
      } catch {
        // The socket stays up. The next notification tries again.
      }
    }
  }

  async function subscribe(sessionId: string): Promise<void> {
    const auth = await currentUser();
    if (auth === null) {
      writeTwitchAlertsPhase("error");
      return;
    }
    let ok = false;
    for (const type of EVENTSUB_TYPES) {
      const created = await createSubscription(fetchImpl, auth, sessionId, type);
      if (created) ok = true;
    }
    writeTwitchAlertsPhase(ok ? "connected" : "error");
  }

  async function appCredentialsReady(): Promise<boolean> {
    try {
      await ensureTwitchAppCredentials(deps);
      const app = await readTwitchAppCredentials(deps.providerStore, deps.masterKey);
      if (app.clientId === "" || app.clientSecret === "") return false;
      const bundle = await readOAuthBundle(deps.providerStore, deps.masterKey, "twitch");
      return bundle !== null;
    } catch {
      return false;
    }
  }

  async function currentUser(): Promise<{ clientId: string; accessToken: string; broadcasterId: string } | null> {
    await ensureTwitchAppCredentials(deps);
    const app = await readTwitchAppCredentials(deps.providerStore, deps.masterKey);
    if (app.clientId === "" || app.clientSecret === "") {
      writeTwitchAlertsPhase("unlinked");
      return null;
    }
    const bundle = await readOAuthBundle(deps.providerStore, deps.masterKey, "twitch");
    if (bundle === null) {
      writeTwitchAlertsPhase("unlinked");
      return null;
    }
    const fresh = await ensureFreshToken(fetchImpl, app, bundle, deps);
    if (fresh === null) {
      writeTwitchAlertsPhase("error");
      return null;
    }
    if (fresh.broadcasterId === "") return null;
    return { clientId: app.clientId, accessToken: fresh.accessToken, broadcasterId: fresh.broadcasterId };
  }

  return {
    async sync() {
      let enabled = false;
      try {
        enabled = (await deps.installations.enabledIds()).has(TWITCH_ALERTS_PLUGIN_ID);
        appearance = parseTwitchAlertAppearance(await deps.secrets.readPublicSettings(TWITCH_ALERTS_PLUGIN_ID));
      } catch {
        return;
      }
      const linked = enabled && (await appCredentialsReady());
      if (!enabled || !linked) {
        session?.stop();
        session = null;
        writeTwitchAlertsPhase("unlinked");
        return;
      }
      if (session !== null) return;
      writeTwitchAlertsPhase("connecting");
      session = createEventSubSession({
        settings: () => appearance,
        onAlerts: (alerts) => {
          void publish(alerts);
        },
        onSubscribe: (sessionId) => {
          void subscribe(sessionId);
        },
        onRevoked: () => {
          writeTwitchAlertsPhase("error");
        },
      });
      session.start();
    },
    stop() {
      session?.stop();
      session = null;
    },
  };
}

function passes(alert: TwitchAlertPayload, appearance: TwitchAlertAppearance): boolean {
  if (alert.kind === "cheer" && alert.bits !== null && alert.bits < appearance.minBits) return false;
  return true;
}

async function ensureFreshToken(
  fetchImpl: typeof fetch,
  app: { clientId: string; clientSecret: string },
  bundle: OAuthBundle,
  deps: { providerStore: PaymentProviderStore; masterKey: Buffer },
): Promise<OAuthBundle | null> {
  const now = Date.now();
  const needsValidate = bundle.validatedAt === 0 || now - bundle.validatedAt >= VALIDATE_EVERY_MS;
  const accessFresh = bundle.accessToken !== "" && bundle.accessExpiresAt > now + 60_000;
  if (accessFresh && !needsValidate && bundle.broadcasterId !== "") return bundle;
  if (!accessFresh) {
    const refreshed = await refreshTwitchAccess(fetchImpl, {
      clientId: app.clientId,
      clientSecret: app.clientSecret,
      refreshToken: bundle.refreshToken,
    });
    if (refreshed === null) return null;
    bundle = {
      ...bundle,
      refreshToken: refreshed.refreshToken,
      accessToken: refreshed.accessToken,
      accessExpiresAt: now + refreshed.expiresIn * 1000,
    };
  }
  if (needsValidate || bundle.broadcasterId === "") {
    const validated = await validateTwitchToken(fetchImpl, bundle.accessToken);
    if (validated === null) return null;
    bundle = {
      ...bundle,
      broadcasterId: validated.userId,
      login: validated.login || bundle.login,
      validatedAt: now,
      accessExpiresAt: now + validated.expiresIn * 1000,
    };
  }
  try {
    await writeOAuthBundle(deps.providerStore, deps.masterKey, "twitch", bundle);
  } catch {
    return bundle;
  }
  return bundle;
}

async function createSubscription(
  fetchImpl: typeof fetch,
  auth: { clientId: string; accessToken: string; broadcasterId: string },
  sessionId: string,
  type: (typeof EVENTSUB_TYPES)[number],
): Promise<boolean> {
  try {
    const response = await fetchImpl("https://api.twitch.tv/helix/eventsub/subscriptions", {
      method: "POST",
      headers: {
        "client-id": auth.clientId,
        authorization: `Bearer ${auth.accessToken}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        type,
        version: "1",
        condition: { broadcaster_user_id: auth.broadcasterId },
        transport: { method: "websocket", session_id: sessionId },
      }),
    });
    return response.status === 202 || response.status === 409;
  } catch {
    return false;
  }
}
