import { openSecret, providerSecretAad, sealSecret, secretAad, type SealedSecret } from "../crypto/secret-box.js";
import type { SecretStore } from "../plugins/settings.js";
import {
  PAYMENT_CREDENTIAL_FIELDS,
  PAYMENT_PROVIDERS,
  isPaymentEnvironment,
  paymentProviderId,
  paymentProviderRef,
  type PaymentCredentialField,
  type PaymentProviderId,
} from "./provider-ids.js";
import type { PaymentProviderStore } from "./provider-store.js";

const scanned = new WeakSet<PaymentProviderStore>();

export interface PaymentMaterial {
  secrets: Record<string, string>;
  settings: Record<string, string | number | boolean>;
}

/**
 * Copy per-plugin payment secrets onto the provider row.
 * Prefers the main plugin (`official.ecpay` / `official.opay`) when that set is complete,
 * otherwise the first method plugin with merchantId, hashKey, and hashIv.
 * Existing provider values are left in place. Old plugin rows are not deleted.
 */
export async function migratePaymentProviderCredentials(options: {
  secrets: SecretStore;
  providerStore: PaymentProviderStore;
  masterKey: Buffer;
}): Promise<void> {
  for (const provider of PAYMENT_PROVIDERS) {
    if (!provider.migrateFromPlugins) continue;
    const configured = new Set(await options.providerStore.readConfiguredKeys(provider.id));
    const missing = PAYMENT_CREDENTIAL_FIELDS.filter((field) => !configured.has(field));
    if (missing.length > 0) {
      const source = await firstCompleteSource(provider.methods.map((method) => method.id), provider.primaryPluginId, options);
      if (source !== null) {
        const sealed: Record<string, SealedSecret> = {};
        for (const field of missing) {
          const plaintext = source.secrets[field];
          if (plaintext === undefined) continue;
          sealed[field] = sealSecret(plaintext, options.masterKey, providerSecretAad(provider.id, field));
        }
        if (Object.keys(sealed).length > 0) await options.providerStore.writeSecrets(provider.id, sealed);
      }
    }

    const environment = await options.providerStore.readEnvironment(provider.id);
    if (!isPaymentEnvironment(environment)) {
      const picked = await firstEnvironment(provider.methods.map((method) => method.id), provider.primaryPluginId, options.secrets);
      if (picked !== null) await options.providerStore.writeEnvironment(provider.id, picked);
    }
  }
}

/** One migration pass per store. Later plugin saves call `migratePaymentProviderCredentials` directly. */
export async function ensurePaymentProviderCredentials(options: {
  secrets: SecretStore;
  providerStore: PaymentProviderStore;
  masterKey: Buffer;
}): Promise<void> {
  if (scanned.has(options.providerStore)) return;
  await migratePaymentProviderCredentials(options);
  scanned.add(options.providerStore);
}

export async function readPaymentMaterial(
  pluginId: string,
  secrets: SecretStore,
  providerStore: PaymentProviderStore,
  masterKey: Buffer,
): Promise<PaymentMaterial> {
  const providerId = paymentProviderId(pluginId);
  if (providerId === null) throw new Error("not a payment provider");
  await ensurePaymentProviderCredentials({ secrets, providerStore, masterKey });
  return readProviderMaterial(providerId, providerStore, masterKey);
}

export async function readProviderMaterial(
  providerId: PaymentProviderId,
  providerStore: PaymentProviderStore,
  masterKey: Buffer,
): Promise<PaymentMaterial> {
  const [sealed, environment] = await Promise.all([
    providerStore.readSealed(providerId),
    providerStore.readEnvironment(providerId),
  ]);
  const secrets: Record<string, string> = {};
  for (const [fieldKey, blob] of Object.entries(sealed)) {
    secrets[fieldKey] = openSecret(blob, masterKey, providerSecretAad(providerId, fieldKey));
  }
  const settings: Record<string, string | number | boolean> = {};
  if (isPaymentEnvironment(environment)) settings.environment = environment;
  return { secrets, settings };
}

export async function providerCredentialsComplete(
  providerId: string,
  providerStore: PaymentProviderStore,
): Promise<boolean> {
  const [keys, environment] = await Promise.all([
    providerStore.readConfiguredKeys(providerId),
    providerStore.readEnvironment(providerId),
  ]);
  const provider = paymentProviderRef(providerId);
  const fields = provider?.credentialFields ?? PAYMENT_CREDENTIAL_FIELDS;
  const needsEnvironment = provider?.requiresEnvironment !== false;
  const configured = new Set(keys);
  return fields.every((field) => configured.has(field)) && (!needsEnvironment || isPaymentEnvironment(environment));
}

async function firstCompleteSource(
  pluginIds: readonly string[],
  primaryPluginId: string,
  options: { secrets: SecretStore; masterKey: Buffer },
): Promise<{ secrets: Record<PaymentCredentialField, string> } | null> {
  const order = [primaryPluginId, ...pluginIds.filter((id) => id !== primaryPluginId)];
  for (const pluginId of order) {
    const opened = await openPluginCredentials(pluginId, options.secrets, options.masterKey);
    if (opened === null) continue;
    return { secrets: opened };
  }
  return null;
}

async function openPluginCredentials(
  pluginId: string,
  store: SecretStore,
  masterKey: Buffer,
): Promise<Record<PaymentCredentialField, string> | null> {
  let sealed: Record<string, SealedSecret>;
  try {
    sealed = await store.readSealed(pluginId);
  } catch {
    return null;
  }
  const opened = {} as Record<PaymentCredentialField, string>;
  for (const field of PAYMENT_CREDENTIAL_FIELDS) {
    const blob = sealed[field];
    if (blob === undefined) return null;
    try {
      opened[field] = openSecret(blob, masterKey, secretAad(pluginId, field));
    } catch {
      return null;
    }
  }
  return opened;
}

async function firstEnvironment(
  pluginIds: readonly string[],
  primaryPluginId: string,
  store: SecretStore,
): Promise<"stage" | "production" | null> {
  const order = [primaryPluginId, ...pluginIds.filter((id) => id !== primaryPluginId)];
  for (const pluginId of order) {
    try {
      const settings = await store.readPublicSettings(pluginId);
      if (isPaymentEnvironment(settings.environment)) return settings.environment;
    } catch {
      continue;
    }
  }
  return null;
}
