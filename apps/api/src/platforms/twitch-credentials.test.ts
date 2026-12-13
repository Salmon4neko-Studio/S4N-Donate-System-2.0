import assert from "node:assert/strict";
import { test } from "node:test";
import { openSecret, providerSecretAad, sealSecret, secretAad } from "../crypto/secret-box.js";
import { createMemoryProviderStore } from "../payments/provider-store.js";
import { createMemorySecretStore } from "../plugins/memory-store.js";
import { migrateTwitchAppCredentials, readTwitchAppCredentials } from "./twitch-credentials.js";

test("twitch app credentials move to the provider AAD and keep the old plugin rows", async () => {
  const masterKey = Buffer.alloc(32, 4);
  const secrets = createMemorySecretStore();
  const providerStore = createMemoryProviderStore();
  await secrets.write("official.twitch-chat", {
    version: "0.1.0",
    publicSettings: { channel: "s4n" },
    secrets: {
      clientId: sealSecret("twitch-client", masterKey, secretAad("official.twitch-chat", "clientId")),
      clientSecret: sealSecret("twitch-secret", masterKey, secretAad("official.twitch-chat", "clientSecret")),
    },
  });

  await migrateTwitchAppCredentials({ secrets, providerStore, masterKey });
  const read = await readTwitchAppCredentials(providerStore, masterKey);
  assert.deepEqual(read, { clientId: "twitch-client", clientSecret: "twitch-secret" });

  const old = await secrets.readSealed("official.twitch-chat");
  assert.equal(openSecret(old.clientId!, masterKey, secretAad("official.twitch-chat", "clientId")), "twitch-client");
  assert.equal(
    openSecret((await providerStore.readSealed("twitch")).clientSecret!, masterKey, providerSecretAad("twitch", "clientSecret")),
    "twitch-secret",
  );
  assert.throws(() =>
    openSecret(old.clientSecret!, masterKey, providerSecretAad("twitch", "clientSecret")),
  );

  await providerStore.writeSecrets("twitch", {
    clientId: sealSecret("kept-id", masterKey, providerSecretAad("twitch", "clientId")),
  });
  await secrets.write("official.twitch-chat", {
    version: "0.1.0",
    publicSettings: { channel: "s4n" },
    secrets: {
      clientId: sealSecret("should-not-replace", masterKey, secretAad("official.twitch-chat", "clientId")),
      clientSecret: sealSecret("twitch-secret", masterKey, secretAad("official.twitch-chat", "clientSecret")),
    },
  });
  await migrateTwitchAppCredentials({ secrets, providerStore, masterKey });
  const again = await readTwitchAppCredentials(providerStore, masterKey);
  assert.equal(again.clientId, "kept-id");
  assert.equal(again.clientSecret, "twitch-secret");
});
