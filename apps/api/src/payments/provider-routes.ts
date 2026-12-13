import type { MiddlewareHandler } from "hono";
import type { Hono } from "hono";
import type { SessionEnv } from "../auth/session.js";
import { rateLimit } from "../auth/rate-limit.js";
import { isRecord, readJson } from "../http.js";
import { providerSecretAad, sealSecret } from "../crypto/secret-box.js";
import type { LoadedPlugin } from "../plugins/catalog.js";
import type { InstallationStore } from "../plugins/installations.js";
import type { SecretStore } from "../plugins/settings.js";
import { migratePaymentProviderCredentials } from "./provider-credentials.js";
import {
  PAYMENT_CREDENTIAL_FIELDS,
  PAYMENT_PROVIDERS,
  isPaymentEnvironment,
  paymentProviderRef,
  type PaymentCredentialField,
} from "./provider-ids.js";
import type { PaymentProviderStore } from "./provider-store.js";

export function registerPaymentProviderRoutes(
  app: Hono<SessionEnv>,
  deps: {
    session: MiddlewareHandler<SessionEnv>;
    guard: MiddlewareHandler<SessionEnv>;
    caller: (header: string | undefined) => string;
    catalog: readonly LoadedPlugin[];
    installations: InstallationStore;
    secrets: SecretStore;
    providerStore: PaymentProviderStore;
    masterKey: Buffer;
  },
): void {
  app.get("/api/payment-providers", deps.session, async (c) => {
    try {
      await migratePaymentProviderCredentials({
        secrets: deps.secrets,
        providerStore: deps.providerStore,
        masterKey: deps.masterKey,
      });
      const enabled = await deps.installations.enabledIds();
      const providers = [];
      for (const provider of PAYMENT_PROVIDERS) {
        const [keys, environment] = await Promise.all([
          deps.providerStore.readConfiguredKeys(provider.id),
          deps.providerStore.readEnvironment(provider.id),
        ]);
        const configured = new Set(keys);
        const methods = [];
        for (const method of provider.methods) {
          const plugin = deps.catalog.find((item) => item.manifest.id === method.id);
          const record = await deps.installations.get(method.id);
          methods.push({
            id: method.id,
            name: plugin?.manifest.name ?? method.label,
            label: method.label,
            enabled: enabled.has(method.id),
            installed: record?.installed === true,
          });
        }
        providers.push({
          id: provider.id,
          name: provider.name,
          environment: isPaymentEnvironment(environment) ? environment : null,
          credentials: {
            merchantId: configured.has("merchantId"),
            hashKey: configured.has("hashKey"),
            hashIv: configured.has("hashIv"),
          },
          methods,
        });
      }
      return c.json({ providers });
    } catch {
      return c.json({ error: "providers_unavailable" }, 503);
    }
  });

  app.put(
    "/api/payment-providers/:providerId",
    deps.session,
    deps.guard,
    rateLimit({
      windowMs: 60_000,
      max: 30,
      key: (c) => `provider:${c.req.param("providerId")}:${deps.caller(c.req.header("x-forwarded-for"))}`,
    }),
    async (c) => {
      const provider = paymentProviderRef(c.req.param("providerId"));
      if (provider === undefined) return c.json({ error: "unknown_provider" }, 404);
      const body = await readJson(c.req.raw);
      if (!body.ok || !isRecord(body.value)) return c.json({ error: "invalid_settings" }, 422);
      const parsed = readCredentialWrite(body.value);
      if (parsed === null) return c.json({ error: "invalid_settings" }, 422);
      try {
        if (Object.keys(parsed.secrets).length > 0) {
          const sealed: Record<string, ReturnType<typeof sealSecret>> = {};
          for (const [field, plaintext] of Object.entries(parsed.secrets)) {
            sealed[field] = sealSecret(plaintext, deps.masterKey, providerSecretAad(provider.id, field));
          }
          await deps.providerStore.writeSecrets(provider.id, sealed);
        }
        if (parsed.environment !== null) await deps.providerStore.writeEnvironment(provider.id, parsed.environment);
        const [keys, environment] = await Promise.all([
          deps.providerStore.readConfiguredKeys(provider.id),
          deps.providerStore.readEnvironment(provider.id),
        ]);
        const configured = new Set(keys);
        return c.json({
          providerId: provider.id,
          environment: isPaymentEnvironment(environment) ? environment : null,
          credentials: {
            merchantId: configured.has("merchantId"),
            hashKey: configured.has("hashKey"),
            hashIv: configured.has("hashIv"),
          },
        });
      } catch {
        return c.json({ error: "settings_unavailable" }, 503);
      }
    },
  );
}

function readCredentialWrite(body: Record<string, unknown>): {
  secrets: Partial<Record<PaymentCredentialField, string>>;
  environment: "stage" | "production" | null;
} | null {
  const allowed = new Set<string>([...PAYMENT_CREDENTIAL_FIELDS, "environment"]);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return null;
  }
  const secrets: Partial<Record<PaymentCredentialField, string>> = {};
  let wrote = false;
  for (const field of PAYMENT_CREDENTIAL_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const value = body[field];
    if (typeof value !== "string") return null;
    if (value.trim() === "") continue;
    secrets[field] = value;
    wrote = true;
  }
  let environment: "stage" | "production" | null = null;
  if (Object.prototype.hasOwnProperty.call(body, "environment")) {
    if (!isPaymentEnvironment(body.environment)) return null;
    environment = body.environment;
    wrote = true;
  }
  if (!wrote) return null;
  return { secrets, environment };
}
