import assert from "node:assert/strict";
import { test } from "node:test";
import { openSecret, providerSecretAad, sealSecret, secretAad } from "../crypto/secret-box.js";
import { createOfficialCatalog } from "../plugins/catalog.js";
import { createMemoryInstallations } from "../plugins/installations.js";
import { createMemorySecretStore } from "../plugins/memory-store.js";
import type { SecretStore } from "../plugins/settings.js";
import {
  migratePaymentProviderCredentials,
  readPaymentMaterial,
} from "./provider-credentials.js";
import { createMemoryProviderStore, type PaymentProviderStore } from "./provider-store.js";
import { paymentMethodReady } from "./readiness.js";

const masterKey = Buffer.alloc(32, 9);

const primary = {
  merchantId: "primary-merchant",
  hashKey: "primary-hash-key",
  hashIv: "primary-hash-iv",
};

const atm = {
  merchantId: "atm-merchant",
  hashKey: "atm-hash-key",
  hashIv: "atm-hash-iv",
};

async function sealPlugin(
  store: SecretStore,
  pluginId: string,
  values: Record<string, string>,
  environment: "stage" | "production",
): Promise<void> {
  const secrets: Record<string, ReturnType<typeof sealSecret>> = {};
  for (const [field, value] of Object.entries(values)) {
    secrets[field] = sealSecret(value, masterKey, secretAad(pluginId, field));
  }
  await store.write(pluginId, { version: "0.2.0", publicSettings: { environment }, secrets });
}

test("migration prefers the main plugin, keeps the old rows, and does not overwrite a complete provider", async () => {
  const secrets = createMemorySecretStore();
  const providerStore = createMemoryProviderStore();
  await sealPlugin(secrets, "official.ecpay-atm", atm, "production");
  await migratePaymentProviderCredentials({ secrets, providerStore, masterKey });
  const fromAtm = await readProvider(providerStore, "ecpay");
  assert.equal(fromAtm.merchantId, atm.merchantId);
  assert.equal(fromAtm.environment, "production");
  assert.equal(
    openSecret((await secrets.readSealed("official.ecpay-atm")).hashKey!, masterKey, secretAad("official.ecpay-atm", "hashKey")),
    atm.hashKey,
  );

  await sealPlugin(secrets, "official.ecpay", primary, "stage");
  const before = await providerStore.readSealed("ecpay");
  await migratePaymentProviderCredentials({ secrets, providerStore, masterKey });
  const after = await providerStore.readSealed("ecpay");
  assert.equal(Buffer.from(after.hashKey!.ciphertext).toString("hex"), Buffer.from(before.hashKey!.ciphertext).toString("hex"));
  const stillAtm = await readProvider(providerStore, "ecpay");
  assert.equal(stillAtm.merchantId, atm.merchantId);

  const fresh = createMemoryProviderStore();
  await migratePaymentProviderCredentials({ secrets, providerStore: fresh, masterKey });
  const preferred = await readProvider(fresh, "ecpay");
  assert.equal(preferred.merchantId, primary.merchantId);
  assert.equal(preferred.hashIv, primary.hashIv);
  assert.equal(preferred.environment, "stage");
  const sealed = await fresh.readSealed("ecpay");
  assert.equal(openSecret(sealed.hashKey!, masterKey, providerSecretAad("ecpay", "hashKey")), primary.hashKey);
  assert.throws(() => openSecret(sealed.hashKey!, masterKey, secretAad("official.ecpay", "hashKey")));
});

test("readers and readiness use provider credentials", async () => {
  const secrets = createMemorySecretStore();
  const providerStore = createMemoryProviderStore();
  await sealPlugin(secrets, "official.opay", primary, "stage");
  await providerStore.writeSecrets("opay", {
    merchantId: sealSecret("provider-merchant", masterKey, providerSecretAad("opay", "merchantId")),
    hashKey: sealSecret("provider-hash-key", masterKey, providerSecretAad("opay", "hashKey")),
    hashIv: sealSecret("provider-hash-iv", masterKey, providerSecretAad("opay", "hashIv")),
  });
  await providerStore.writeEnvironment("opay", "production");
  const material = await readPaymentMaterial("official.opay-cvs", secrets, providerStore, masterKey);
  assert.equal(material.secrets.merchantId, "provider-merchant");
  assert.equal(material.settings.environment, "production");
  assert.equal(JSON.stringify(material).includes(primary.hashKey), false);

  const catalog = createOfficialCatalog();
  const plugin = catalog.find((item) => item.manifest.id === "official.opay-cvs");
  assert.ok(plugin);
  const installations = createMemoryInstallations();
  assert.equal(await paymentMethodReady(plugin, installations, secrets, providerStore, masterKey), false);
  await installations.setEnabled("official.opay-cvs", true, "0.1.0");
  assert.equal(await paymentMethodReady(plugin, installations, secrets, providerStore, masterKey), true);
});

async function readProvider(
  store: PaymentProviderStore,
  providerId: "ecpay" | "opay",
): Promise<{ merchantId: string; hashIv: string; environment: string | null }> {
  const sealed = await store.readSealed(providerId);
  return {
    merchantId: openSecret(sealed.merchantId!, masterKey, providerSecretAad(providerId, "merchantId")),
    hashIv: openSecret(sealed.hashIv!, masterKey, providerSecretAad(providerId, "hashIv")),
    environment: await store.readEnvironment(providerId),
  };
}
