import type { LoadedPlugin } from "../plugins/catalog.js";
import type { InstallationStore } from "../plugins/installations.js";
import type { SecretStore } from "../plugins/settings.js";
import { ensurePaymentProviderCredentials, providerCredentialsComplete } from "./provider-credentials.js";
import { paymentProviderId } from "./provider-ids.js";
import type { PaymentProviderStore } from "./provider-store.js";

/** A method is ready when it is enabled and its provider has keys plus a valid environment. */
export async function paymentMethodReady(
  plugin: LoadedPlugin,
  installations: InstallationStore,
  secrets: SecretStore,
  providerStore: PaymentProviderStore,
  masterKey: Buffer,
): Promise<boolean> {
  const enabled = (await installations.enabledIds()).has(plugin.manifest.id);
  if (!enabled) return false;
  const providerId = paymentProviderId(plugin.manifest.id);
  if (providerId === null) return false;
  await ensurePaymentProviderCredentials({ secrets, providerStore, masterKey });
  return providerCredentialsComplete(providerId, providerStore);
}
