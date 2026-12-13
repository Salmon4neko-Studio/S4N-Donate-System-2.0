import { YOUTUBE_CHAT_PLUGIN_ID, type YouTubeLiveAuth } from "s4n-donate-system-2.0-plugin-youtube-chat";
import { decryptPluginSecrets } from "../plugins/secrets.js";
import type { SecretStore } from "../plugins/settings.js";
import type { PaymentProviderStore } from "../payments/provider-store.js";
import { readOAuthBundle, writeOAuthBundle } from "../oauth/accounts.js";
import { refreshGoogleAccess } from "../oauth/google.js";

const SKEW_MS = 60_000;

/** Refreshes the YouTube access token in this process. The refresh token stays sealed. */
export function createYouTubeAccessTokenProvider(deps: {
  secrets: SecretStore;
  providerStore: PaymentProviderStore;
  masterKey: Buffer;
  fetchImpl?: typeof fetch;
}): YouTubeLiveAuth {
  const fetchImpl = deps.fetchImpl ?? fetch;
  return {
    async accessToken() {
      let clientId = "";
      let clientSecret = "";
      try {
        const secrets = await decryptPluginSecrets(YOUTUBE_CHAT_PLUGIN_ID, deps.secrets, deps.masterKey);
        clientId = secrets.clientId?.trim() ?? "";
        clientSecret = secrets.clientSecret?.trim() ?? "";
      } catch {
        return { ok: false, reason: "error" };
      }
      const bundle = await readOAuthBundle(deps.providerStore, deps.masterKey, "youtube");
      if (bundle === null || clientId === "" || clientSecret === "") return { ok: false, reason: "unlinked" };
      if (bundle.accessToken !== "" && bundle.accessExpiresAt > Date.now() + SKEW_MS) {
        return { ok: true, token: bundle.accessToken };
      }
      const refreshed = await refreshGoogleAccess(fetchImpl, {
        clientId,
        clientSecret,
        refreshToken: bundle.refreshToken,
      });
      if (refreshed === null) return { ok: false, reason: "error" };
      try {
        await writeOAuthBundle(deps.providerStore, deps.masterKey, "youtube", {
          ...bundle,
          refreshToken: refreshed.refreshToken,
          accessToken: refreshed.accessToken,
          accessExpiresAt: Date.now() + refreshed.expiresIn * 1000,
        });
      } catch {
        return { ok: true, token: refreshed.accessToken };
      }
      return { ok: true, token: refreshed.accessToken };
    },
  };
}
