import assert from "node:assert/strict";
import { test } from "node:test";
import { openSecret, providerSecretAad, sealSecret } from "../crypto/secret-box.js";
import { createMemoryProviderStore } from "../payments/provider-store.js";
import { deleteOAuthBundle, emptyOAuthBundle, readOAuthBundle, writeOAuthBundle } from "./accounts.js";

test("oauth bundles round-trip under the provider AAD and are not readable with another", async () => {
  const masterKey = Buffer.alloc(32, 9);
  const store = createMemoryProviderStore();
  const bundle = emptyOAuthBundle("refresh-token-value");
  bundle.accessToken = "access-token-value";
  bundle.channelName = "小光頻道";
  bundle.broadcasterId = "12345";
  await writeOAuthBundle(store, masterKey, "youtube", bundle);

  const opened = await readOAuthBundle(store, masterKey, "youtube");
  assert.equal(opened?.refreshToken, "refresh-token-value");
  assert.equal(opened?.accessToken, "access-token-value");
  assert.equal(opened?.channelName, "小光頻道");

  const sealed = await store.readSealed("oauth.youtube");
  assert.ok(sealed.bundle);
  assert.throws(() => openSecret(sealed.bundle!, masterKey, providerSecretAad("oauth.twitch", "bundle")));
  assert.throws(() => openSecret(sealed.bundle!, masterKey, providerSecretAad("twitch", "clientSecret")));
  const plaintext = openSecret(sealed.bundle!, masterKey, providerSecretAad("oauth.youtube", "bundle"));
  assert.equal(plaintext.includes("refresh-token-value"), true);

  const swapped = sealSecret("other", masterKey, providerSecretAad("oauth.twitch", "bundle"));
  assert.notEqual(Buffer.from(swapped.ciphertext).toString("utf8"), plaintext);

  await deleteOAuthBundle(store, "youtube");
  assert.equal(await readOAuthBundle(store, masterKey, "youtube"), null);
});
