import type { Context, Hono, MiddlewareHandler } from "hono";
import { YOUTUBE_CHAT_PLUGIN_ID, readYouTubeRuntime } from "s4n-donate-system-2.0-plugin-youtube-chat";
import { TWITCH_ALERTS_PLUGIN_ID } from "s4n-donate-system-2.0-plugin-twitch-alerts";
import type { SessionEnv } from "../auth/session.js";
import { readSessionId } from "../auth/cookie.js";
import type { AuthService } from "../auth/service.js";
import { rateLimit } from "../auth/rate-limit.js";
import { decryptPluginSecrets } from "../plugins/secrets.js";
import type { InstallationStore } from "../plugins/installations.js";
import type { MarketplaceService } from "../plugins/marketplace/service.js";
import type { SecretStore } from "../plugins/settings.js";
import type { PaymentProviderStore } from "../payments/provider-store.js";
import { presentTwitchLinkPhase, readTwitchAlertsPhase } from "../twitch/phase.js";
import { deleteOAuthBundle, emptyOAuthBundle, readOAuthBundle, writeOAuthBundle } from "./accounts.js";
import { exchangeGoogleCode, googleChannel, revokeGoogle } from "./google.js";
import { createPkce } from "./pkce.js";
import { oauthRedirectUri } from "./redirect.js";
import type { OAuthStateStore } from "./state.js";
import { exchangeTwitchCode, revokeTwitch, twitchDisplayName } from "./twitch-user.js";
import { readTwitchAppCredentials } from "../platforms/twitch-credentials.js";

const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const TWITCH_SCOPES = "channel:read:subscriptions bits:read";

export function registerOAuthRoutes(
  app: Hono<SessionEnv>,
  deps: {
    session: MiddlewareHandler<SessionEnv>;
    guard: MiddlewareHandler<SessionEnv>;
    dashboardOrigin: string;
    auth: AuthService;
    secrets: SecretStore;
    providerStore: PaymentProviderStore;
    installations: InstallationStore;
    marketplace: MarketplaceService;
    masterKey: Buffer;
    states: OAuthStateStore;
    fetchImpl?: typeof fetch;
    caller: (header: string | undefined) => string;
    /** Refresh overlay hosts right after a link or disconnect, without waiting for the next tick. */
    onOAuthChanged?: (provider: "youtube" | "twitch") => void;
  },
): void {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const limited = rateLimit({
    windowMs: 60_000,
    max: 10,
    key: (c) => `oauth:${deps.caller(c.req.header("x-forwarded-for"))}`,
  });

  app.get("/api/oauth/youtube/status", deps.session, async (c) => {
    return c.json(await youtubeStatus(deps));
  });

  app.get("/api/oauth/twitch/status", deps.session, async (c) => {
    return c.json(await twitchStatus(deps));
  });

  app.post("/api/oauth/youtube/start", deps.session, deps.guard, limited, async (c) => {
    const ready = await requireInstalled(deps, YOUTUBE_CHAT_PLUGIN_ID);
    if (ready !== true) return c.json({ error: ready }, 409);
    const creds = await googleClient(deps);
    if (creds === null) return c.json({ error: "client_unconfigured" }, 409);
    const sessionId = c.get("sessionId");
    const pkce = createPkce();
    const state = deps.states.issue({ sessionId, provider: "youtube", verifier: pkce.verifier, now: Date.now() });
    const redirectUri = oauthRedirectUri(deps.dashboardOrigin, "youtube");
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", creds.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", YOUTUBE_SCOPE);
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", pkce.challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    return c.json({ url: url.toString() });
  });

  app.post("/api/oauth/twitch/start", deps.session, deps.guard, limited, async (c) => {
    const ready = await requireInstalled(deps, TWITCH_ALERTS_PLUGIN_ID);
    if (ready !== true) return c.json({ error: ready }, 409);
    const creds = await readTwitchAppCredentials(deps.providerStore, deps.masterKey);
    if (creds.clientId === "" || creds.clientSecret === "") return c.json({ error: "client_unconfigured" }, 409);
    const sessionId = c.get("sessionId");
    const pkce = createPkce();
    const state = deps.states.issue({ sessionId, provider: "twitch", verifier: pkce.verifier, now: Date.now() });
    const redirectUri = oauthRedirectUri(deps.dashboardOrigin, "twitch");
    const url = new URL("https://id.twitch.tv/oauth2/authorize");
    url.searchParams.set("client_id", creds.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", TWITCH_SCOPES);
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", pkce.challenge);
    url.searchParams.set("code_challenge_method", "S256");
    return c.json({ url: url.toString() });
  });

  app.get("/api/oauth/youtube/callback", async (c) => {
    const back = settingsUrl(deps.dashboardOrigin, "/plugins/official.chat-overlay/settings", "youtube");
    const session = await currentSession(c, deps.auth);
    if (session === null) return c.redirect(loginUrl(deps.dashboardOrigin), 303);
    const code = readCode(c.req.query("code"));
    const state = c.req.query("state") ?? "";
    const verifier = deps.states.consume({ state, sessionId: session.sessionId, provider: "youtube", now: Date.now() });
    if (code === null || verifier === null) return c.redirect(back("error"), 303);
    const creds = await googleClient(deps);
    if (creds === null) return c.redirect(back("error"), 303);
    const tokens = await exchangeGoogleCode(fetchImpl, {
      ...creds,
      code,
      redirectUri: oauthRedirectUri(deps.dashboardOrigin, "youtube"),
      verifier,
    });
    if (tokens === null) return c.redirect(back("error"), 303);
    const channel = await googleChannel(fetchImpl, tokens.accessToken);
    const bundle = emptyOAuthBundle(tokens.refreshToken);
    bundle.accessToken = tokens.accessToken;
    bundle.accessExpiresAt = Date.now() + tokens.expiresIn * 1000;
    bundle.channelId = channel?.id ?? "";
    bundle.channelName = channel?.title ?? "";
    try {
      await writeOAuthBundle(deps.providerStore, deps.masterKey, "youtube", bundle);
    } catch {
      return c.redirect(back("error"), 303);
    }
    notifyOAuth(deps, "youtube");
    return c.redirect(back("linked"), 303);
  });

  app.get("/api/oauth/twitch/callback", async (c) => {
    const back = settingsUrl(deps.dashboardOrigin, "/plugins/official.twitch-alerts/settings", "twitch");
    const session = await currentSession(c, deps.auth);
    if (session === null) return c.redirect(loginUrl(deps.dashboardOrigin), 303);
    const code = readCode(c.req.query("code"));
    const state = c.req.query("state") ?? "";
    const verifier = deps.states.consume({ state, sessionId: session.sessionId, provider: "twitch", now: Date.now() });
    if (code === null || verifier === null) return c.redirect(back("error"), 303);
    const creds = await readTwitchAppCredentials(deps.providerStore, deps.masterKey);
    if (creds.clientId === "" || creds.clientSecret === "") return c.redirect(back("error"), 303);
    const tokens = await exchangeTwitchCode(fetchImpl, {
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
      code,
      redirectUri: oauthRedirectUri(deps.dashboardOrigin, "twitch"),
      verifier,
    });
    if (tokens === null) return c.redirect(back("error"), 303);
    const user = await twitchDisplayName(fetchImpl, creds.clientId, tokens.accessToken);
    const bundle = emptyOAuthBundle(tokens.refreshToken);
    bundle.accessToken = tokens.accessToken;
    bundle.accessExpiresAt = Date.now() + tokens.expiresIn * 1000;
    bundle.broadcasterId = user?.id ?? "";
    bundle.login = user?.login ?? "";
    bundle.channelName = user?.displayName ?? user?.login ?? "";
    bundle.validatedAt = Date.now();
    try {
      await writeOAuthBundle(deps.providerStore, deps.masterKey, "twitch", bundle);
    } catch {
      return c.redirect(back("error"), 303);
    }
    notifyOAuth(deps, "twitch");
    return c.redirect(back("linked"), 303);
  });

  app.post("/api/oauth/youtube/disconnect", deps.session, deps.guard, async (c) => {
    const bundle = await readOAuthBundle(deps.providerStore, deps.masterKey, "youtube");
    if (bundle !== null) await revokeGoogle(fetchImpl, bundle.refreshToken || bundle.accessToken);
    await deleteOAuthBundle(deps.providerStore, "youtube");
    notifyOAuth(deps, "youtube");
    return c.json({ linked: false });
  });

  app.post("/api/oauth/twitch/disconnect", deps.session, deps.guard, async (c) => {
    const bundle = await readOAuthBundle(deps.providerStore, deps.masterKey, "twitch");
    const creds = await readTwitchAppCredentials(deps.providerStore, deps.masterKey);
    if (bundle !== null) await revokeTwitch(fetchImpl, creds.clientId, bundle.refreshToken || bundle.accessToken);
    await deleteOAuthBundle(deps.providerStore, "twitch");
    notifyOAuth(deps, "twitch");
    return c.json({ linked: false });
  });
}

function notifyOAuth(
  deps: { onOAuthChanged?: (provider: "youtube" | "twitch") => void },
  provider: "youtube" | "twitch",
): void {
  try {
    deps.onOAuthChanged?.(provider);
  } catch {
    // The token is already stored. The next host tick can retry.
  }
}

async function youtubeStatus(deps: {
  providerStore: PaymentProviderStore;
  masterKey: Buffer;
  dashboardOrigin: string;
}): Promise<{ linked: boolean; channelName: string | null; phase: string; redirectUri: string }> {
  const bundle = await readOAuthBundle(deps.providerStore, deps.masterKey, "youtube");
  const runtime = readYouTubeRuntime().phase;
  const linked = bundle !== null;
  const phase = !linked ? "unlinked" : runtime === "unlinked" ? "waiting" : runtime;
  return {
    linked,
    channelName: bundle?.channelName || null,
    phase,
    redirectUri: oauthRedirectUri(deps.dashboardOrigin, "youtube"),
  };
}

async function twitchStatus(deps: {
  providerStore: PaymentProviderStore;
  masterKey: Buffer;
  dashboardOrigin: string;
  installations: InstallationStore;
}): Promise<{ linked: boolean; channelName: string | null; login: string | null; phase: string; redirectUri: string }> {
  const bundle = await readOAuthBundle(deps.providerStore, deps.masterKey, "twitch");
  const linked = bundle !== null;
  let pluginEnabled = false;
  if (linked) {
    try {
      pluginEnabled = (await deps.installations.enabledIds()).has(TWITCH_ALERTS_PLUGIN_ID);
    } catch {
      pluginEnabled = true;
    }
  }
  return {
    linked,
    channelName: bundle?.channelName || null,
    login: bundle?.login || null,
    phase: presentTwitchLinkPhase({ linked, pluginEnabled, runtime: readTwitchAlertsPhase() }),
    redirectUri: oauthRedirectUri(deps.dashboardOrigin, "twitch"),
  };
}

async function googleClient(deps: { secrets: SecretStore; masterKey: Buffer }): Promise<{ clientId: string; clientSecret: string } | null> {
  try {
    const secrets = await decryptPluginSecrets(YOUTUBE_CHAT_PLUGIN_ID, deps.secrets, deps.masterKey);
    const clientId = secrets.clientId?.trim() ?? "";
    const clientSecret = secrets.clientSecret?.trim() ?? "";
    if (clientId === "" || clientSecret === "") return null;
    return { clientId, clientSecret };
  } catch {
    return null;
  }
}

async function requireInstalled(
  deps: { marketplace: MarketplaceService; installations: InstallationStore },
  pluginId: string,
): Promise<true | "not_installed" | "plugins_unavailable"> {
  try {
    await deps.marketplace.ready();
    const record = await deps.installations.get(pluginId);
    return record?.installed === true ? true : "not_installed";
  } catch {
    return "plugins_unavailable";
  }
}

async function currentSession(c: Context, auth: AuthService): Promise<{ sessionId: string } | null> {
  try {
    const found = await auth.authenticate(readSessionId(c));
    if (found === null) return null;
    return { sessionId: found.session.id };
  } catch {
    return null;
  }
}

function readCode(value: string | undefined): string | null {
  if (value === undefined || value.length < 8 || value.length > 2048) return null;
  if (/[\s\u0000-\u001F]/.test(value)) return null;
  return value;
}

function settingsUrl(origin: string, path: string, key: string): (result: "linked" | "error") => string {
  return (result) => {
    const url = new URL(path, origin);
    url.searchParams.set(key, result);
    return url.toString();
  };
}

function loginUrl(origin: string): string {
  return new URL("/login", origin).toString();
}
