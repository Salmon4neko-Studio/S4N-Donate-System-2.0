import type { MiddlewareHandler } from "hono";
import type { Hono } from "hono";
import type { SessionEnv } from "../auth/session.js";
import { rateLimit } from "../auth/rate-limit.js";
import { isRecord, readJson } from "../http.js";
import { providerSecretAad, sealSecret } from "../crypto/secret-box.js";
import type { LoadedPlugin } from "../plugins/catalog.js";
import type { InstallationStore } from "../plugins/installations.js";
import type { SecretStore } from "../plugins/settings.js";
import {
  effectiveMethodName,
  parseDisplayNameMap,
  readStoredDisplayName,
  writeStoredDisplayName,
} from "./display-name.js";
import { migratePaymentProviderCredentials } from "./provider-credentials.js";
import {
  PAYMENT_PROVIDERS,
  STRIPE_WEBHOOK_PATH,
  isPaymentEnvironment,
  paymentProviderRef,
  type PaymentProviderRef,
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
    publicBaseUrl: string;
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
      for (const provider of PAYMENT_PROVIDERS) providers.push(await providerView(provider, deps, enabled));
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
      const parsed = readProviderWrite(provider, body.value);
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
        for (const [pluginId, displayName] of Object.entries(parsed.displayNames)) {
          const plugin = deps.catalog.find((item) => item.manifest.id === pluginId);
          if (plugin === undefined) return c.json({ error: "unknown_provider" }, 404);
          await writeStoredDisplayName(deps.secrets, pluginId, plugin.manifest.version, displayName);
        }
        const enabled = await deps.installations.enabledIds();
        const listed = await providerView(provider, deps, enabled);
        return c.json({
          providerId: provider.id,
          environment: listed.environment,
          requiresEnvironment: listed.requiresEnvironment,
          credentials: listed.credentials,
          webhookUrl: listed.webhookUrl,
          methods: listed.methods.map((method) => ({
            id: method.id,
            defaultName: method.defaultName,
            displayName: method.displayName,
          })),
        });
      } catch {
        return c.json({ error: "settings_unavailable" }, 503);
      }
    },
  );
}

async function providerView(
  provider: PaymentProviderRef,
  deps: {
    catalog: readonly LoadedPlugin[];
    installations: InstallationStore;
    secrets: SecretStore;
    providerStore: PaymentProviderStore;
    publicBaseUrl: string;
  },
  enabled: ReadonlySet<string>,
) {
  const [keys, environment] = await Promise.all([
    deps.providerStore.readConfiguredKeys(provider.id),
    deps.providerStore.readEnvironment(provider.id),
  ]);
  const configured = new Set(keys);
  const credentials: Record<string, boolean> = {};
  for (const field of provider.credentialFields) credentials[field] = configured.has(field);
  const methods = [];
  for (const method of provider.methods) {
    const plugin = deps.catalog.find((item) => item.manifest.id === method.id);
    const record = await deps.installations.get(method.id);
    const defaultName = plugin?.manifest.name ?? method.label;
    const displayName = await readStoredDisplayName(deps.secrets, method.id);
    methods.push({
      id: method.id,
      name: effectiveMethodName(defaultName, displayName),
      label: method.label,
      defaultName,
      displayName: displayName ?? "",
      enabled: enabled.has(method.id),
      installed: record?.installed === true,
    });
  }
  return {
    id: provider.id,
    name: provider.name,
    environment: provider.requiresEnvironment && isPaymentEnvironment(environment) ? environment : null,
    requiresEnvironment: provider.requiresEnvironment,
    credentials,
    webhookUrl: provider.id === "stripe" ? `${deps.publicBaseUrl}${STRIPE_WEBHOOK_PATH}` : null,
    methods,
  };
}

function readProviderWrite(
  provider: PaymentProviderRef,
  body: Record<string, unknown>,
): {
  secrets: Record<string, string>;
  environment: "stage" | "production" | null;
  displayNames: Record<string, string | null>;
} | null {
  const allowed = new Set<string>([...provider.credentialFields, "displayNames"]);
  if (provider.requiresEnvironment) allowed.add("environment");
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return null;
  }
  const secrets: Record<string, string> = {};
  let wrote = false;
  for (const field of provider.credentialFields) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const value = body[field];
    if (typeof value !== "string") return null;
    const stored = provider.id === "stripe" ? value.trim() : value;
    if (stored.trim() === "") continue;
    secrets[field] = stored;
    wrote = true;
  }
  let environment: "stage" | "production" | null = null;
  if (provider.requiresEnvironment && Object.prototype.hasOwnProperty.call(body, "environment")) {
    if (!isPaymentEnvironment(body.environment)) return null;
    environment = body.environment;
    wrote = true;
  }
  let displayNames: Record<string, string | null> = {};
  if (Object.prototype.hasOwnProperty.call(body, "displayNames")) {
    const parsed = parseDisplayNameMap(
      provider.methods.map((method) => method.id),
      body.displayNames,
    );
    if (parsed === null) return null;
    displayNames = parsed;
    if (Object.keys(parsed).length > 0) wrote = true;
  }
  if (!wrote) return null;
  return { secrets, environment, displayNames };
}
