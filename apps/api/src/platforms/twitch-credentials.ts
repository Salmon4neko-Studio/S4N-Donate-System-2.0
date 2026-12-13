import { openSecret, providerSecretAad, sealSecret, secretAad } from "../crypto/secret-box.js";
import type { PaymentProviderStore } from "../payments/provider-store.js";
import type { SecretStore } from "../plugins/settings.js";

export const TWITCH_PROVIDER_ID = "twitch";
export const TWITCH_CHAT_PLUGIN_ID = "official.twitch-chat";
export const TWITCH_APP_FIELDS = ["clientId", "clientSecret"] as const;
export type TwitchAppField = (typeof TWITCH_APP_FIELDS)[number];

const scanned = new WeakSet<PaymentProviderStore>();

/**
 * Copy twitch-chat clientId / clientSecret onto provider `twitch`.
 * Decrypts the plugin AAD and seals the provider AAD. Existing provider values stay.
 * The old plugin rows are kept.
 */
export async function migrateTwitchAppCredentials(options: {
  secrets: SecretStore;
  providerStore: PaymentProviderStore;
  masterKey: Buffer;
}): Promise<void> {
  const configured = new Set(await options.providerStore.readConfiguredKeys(TWITCH_PROVIDER_ID));
  const missing = TWITCH_APP_FIELDS.filter((field) => !configured.has(field));
  if (missing.length === 0) return;
  let sealed: Awaited<ReturnType<SecretStore["readSealed"]>>;
  try {
    sealed = await options.secrets.readSealed(TWITCH_CHAT_PLUGIN_ID);
  } catch {
    return;
  }
  const next: Record<string, ReturnType<typeof sealSecret>> = {};
  for (const field of missing) {
    const blob = sealed[field];
    if (blob === undefined) continue;
    let plaintext = "";
    try {
      plaintext = openSecret(blob, options.masterKey, secretAad(TWITCH_CHAT_PLUGIN_ID, field));
    } catch {
      continue;
    }
    if (plaintext.trim() === "") continue;
    next[field] = sealSecret(plaintext, options.masterKey, providerSecretAad(TWITCH_PROVIDER_ID, field));
  }
  if (Object.keys(next).length > 0) await options.providerStore.writeSecrets(TWITCH_PROVIDER_ID, next);
}

export async function ensureTwitchAppCredentials(options: {
  secrets: SecretStore;
  providerStore: PaymentProviderStore;
  masterKey: Buffer;
}): Promise<void> {
  if (scanned.has(options.providerStore)) return;
  await migrateTwitchAppCredentials(options);
  scanned.add(options.providerStore);
}

export async function readTwitchAppCredentials(
  providerStore: PaymentProviderStore,
  masterKey: Buffer,
): Promise<{ clientId: string; clientSecret: string }> {
  const sealed = await providerStore.readSealed(TWITCH_PROVIDER_ID);
  return {
    clientId: openField(sealed.clientId, masterKey, "clientId"),
    clientSecret: openField(sealed.clientSecret, masterKey, "clientSecret"),
  };
}

export async function twitchAppConfigured(providerStore: PaymentProviderStore): Promise<{ clientId: boolean; clientSecret: boolean }> {
  const keys = new Set(await providerStore.readConfiguredKeys(TWITCH_PROVIDER_ID));
  return { clientId: keys.has("clientId"), clientSecret: keys.has("clientSecret") };
}

function openField(
  blob: { ciphertext: Uint8Array; iv: Uint8Array; authTag: Uint8Array } | undefined,
  masterKey: Buffer,
  field: TwitchAppField,
): string {
  if (blob === undefined) return "";
  try {
    return openSecret(blob, masterKey, providerSecretAad(TWITCH_PROVIDER_ID, field)).trim();
  } catch {
    return "";
  }
}
