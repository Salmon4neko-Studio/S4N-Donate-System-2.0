import type { Hono, MiddlewareHandler } from "hono";
import { providerSecretAad, sealSecret } from "../crypto/secret-box.js";
import { isRecord, readJson } from "../http.js";
import { rateLimit } from "../auth/rate-limit.js";
import type { SessionEnv } from "../auth/session.js";
import type { PaymentProviderStore } from "../payments/provider-store.js";
import type { SecretStore } from "../plugins/settings.js";
import { oauthRedirectUri } from "../oauth/redirect.js";
import {
  TWITCH_APP_FIELDS,
  TWITCH_PROVIDER_ID,
  ensureTwitchAppCredentials,
  twitchAppConfigured,
  type TwitchAppField,
} from "./twitch-credentials.js";

export function registerTwitchAppRoutes(
  app: Hono<SessionEnv>,
  deps: {
    session: MiddlewareHandler<SessionEnv>;
    guard: MiddlewareHandler<SessionEnv>;
    caller: (header: string | undefined) => string;
    secrets: SecretStore;
    providerStore: PaymentProviderStore;
    masterKey: Buffer;
    dashboardOrigin: string;
  },
): void {
  app.get("/api/platform-providers/twitch", deps.session, async (c) => {
    try {
      await ensureTwitchAppCredentials(deps);
      const configured = await twitchAppConfigured(deps.providerStore);
      return c.json({ ...configured, redirectUri: oauthRedirectUri(deps.dashboardOrigin, "twitch") });
    } catch {
      return c.json({ error: "providers_unavailable" }, 503);
    }
  });

  app.put(
    "/api/platform-providers/twitch",
    deps.session,
    deps.guard,
    rateLimit({
      windowMs: 60_000,
      max: 30,
      key: (c) => `twitch-app:${deps.caller(c.req.header("x-forwarded-for"))}`,
    }),
    async (c) => {
      const body = await readJson(c.req.raw);
      if (!body.ok || !isRecord(body.value)) return c.json({ error: "invalid_settings" }, 422);
      const parsed = readWrite(body.value);
      if (parsed === null) return c.json({ error: "invalid_settings" }, 422);
      try {
        await ensureTwitchAppCredentials(deps);
        if (Object.keys(parsed).length > 0) {
          const sealed: Record<string, ReturnType<typeof sealSecret>> = {};
          for (const [field, plaintext] of Object.entries(parsed)) {
            sealed[field] = sealSecret(plaintext, deps.masterKey, providerSecretAad(TWITCH_PROVIDER_ID, field));
          }
          await deps.providerStore.writeSecrets(TWITCH_PROVIDER_ID, sealed);
        }
        const configured = await twitchAppConfigured(deps.providerStore);
        return c.json({ ...configured, redirectUri: oauthRedirectUri(deps.dashboardOrigin, "twitch") });
      } catch {
        return c.json({ error: "settings_unavailable" }, 503);
      }
    },
  );
}

function readWrite(body: Record<string, unknown>): Partial<Record<TwitchAppField, string>> | null {
  const allowed = new Set<string>(TWITCH_APP_FIELDS);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return null;
  }
  const secrets: Partial<Record<TwitchAppField, string>> = {};
  for (const field of TWITCH_APP_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const value = body[field];
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (trimmed === "") continue;
    if (trimmed.length > 200 || /[\r\n\u0000]/.test(trimmed)) return null;
    secrets[field] = trimmed;
  }
  if (Object.keys(secrets).length === 0) return null;
  return secrets;
}
