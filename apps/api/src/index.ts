import { serve } from "@hono/node-server";
import { config as loadDotenv } from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { WebSocketServer } from "ws";
import { createApp } from "./app.js";
import { createAuthService } from "./auth/service.js";
import { createPrismaAuthStore } from "./auth/prisma-store.js";
import { parseMasterKey } from "./crypto/master-key.js";
import { createPrisma } from "./db.js";
import { loadEnv } from "./env.js";
import { clientAccessLine, forwardedRequest } from "./http.js";
import { expireDueOrders, startPaymentExpiry } from "./payments/expiry.js";
import { createPrismaLedger } from "./payments/prisma-ledger.js";
import { createOfficialCatalog, createPaymentRegistry } from "./plugins/catalog.js";
import { createPrismaInstallations } from "./plugins/prisma-installations.js";
import { createPrismaSecretStore } from "./plugins/prisma-store.js";
import { createPrismaProviderStore } from "./payments/provider-store.js";
import { migratePaymentProviderCredentials } from "./payments/provider-credentials.js";
import { bindYouTubeLiveAuth } from "s4n-donate-system-2.0-plugin-youtube-chat";
import { TWITCH_CHAT_PLUGIN_ID } from "s4n-donate-system-2.0-plugin-twitch-chat";
import { createYouTubeAccessTokenProvider } from "./oauth/youtube-token.js";
import { migrateTwitchAppCredentials, readTwitchAppCredentials } from "./platforms/twitch-credentials.js";
import { createTwitchAlertsHost } from "./twitch/alerts-host.js";
import { createReleaseChecker } from "./updates/release-check.js";
import { readAppVersion } from "./updates/app-version.js";
import { createBundledMarketplace } from "./plugins/marketplace/service.js";
import { createChatHost } from "./chat/host.js";
import { createDurableBus } from "./realtime/bus.js";
import { mountDashboardSocket } from "./realtime/dashboard-socket.js";
import { createPostgresEventStore } from "./realtime/postgres-store.js";
import { mountOverlaySocket } from "./realtime/overlay-socket.js";
import { canvasPlugins, viewLayout } from "./realtime/overlay-layout.js";
import { createOverlayGuideHub } from "./realtime/overlay-guides.js";
import { createPrismaOverlayLayoutStore } from "./realtime/prisma-overlay-layout.js";
import { decorateOverlaySettings, forgetRetiredGoalSetting, publishGoalProgress } from "./realtime/overlay-state.js";
import { createAlertSoundStore } from "./alerts/sound.js";
import { createDonateAssetStore } from "./donate/assets.js";
import { createPrismaDonatePageStore } from "./donate/prisma-store.js";
import { startEventRetention } from "./realtime/retention.js";

const envCandidates = [
  resolve(import.meta.dirname, "../../..", ".env"),
  resolve(import.meta.dirname, "..", ".env"),
];
const envPath = envCandidates.find((path) => existsSync(path));
const examplePath = resolve(import.meta.dirname, "../../..", ".env.example");
if (envPath !== undefined) {
  loadDotenv({ path: envPath });
} else if (process.env.S4N_ENV !== "production" && existsSync(examplePath)) {
  loadDotenv({ path: examplePath });
  console.warn("Loaded .env.example because .env is missing.");
}

async function main(): Promise<void> {
  const env = loadEnv();
  const masterKey = parseMasterKey(env.masterKey, env.env);
  const catalog = createOfficialCatalog();
  const providers = createPaymentRegistry(catalog);
  const prisma = createPrisma(env.databaseUrl);
  const eventStore = createPostgresEventStore(prisma, env.databaseUrl);
  const bus = createDurableBus(eventStore);
  await bus.start();
  const stopRetention = startEventRetention(
    eventStore,
    {
      chatMs: env.eventChatRetentionHours * 3_600_000,
      defaultMs: env.eventRetentionDays * 86_400_000,
    },
    env.eventCleanupIntervalMinutes * 60_000,
  );
  const auth = createAuthService({ store: createPrismaAuthStore(prisma), masterKey });
  const installations = createPrismaInstallations(prisma);
  const secrets = createPrismaSecretStore(prisma);
  const providerStore = createPrismaProviderStore(prisma);
  const marketplace = createBundledMarketplace({ installations, secrets, bus });
  const releaseCheck = createReleaseChecker({ enabled: env.updateCheck, current: readAppVersion() });

  bindYouTubeLiveAuth(createYouTubeAccessTokenProvider({ secrets, providerStore, masterKey }));
  const chatHost = createChatHost({
    catalog,
    installations,
    secrets,
    masterKey,
    bus,
    supplementSecrets: async (pluginId) => {
      if (pluginId !== TWITCH_CHAT_PLUGIN_ID) return {};
      await migrateTwitchAppCredentials({ secrets, providerStore, masterKey });
      return readTwitchAppCredentials(providerStore, masterKey);
    },
  });
  const twitchAlerts = createTwitchAlertsHost({ installations, secrets, providerStore, masterKey, bus });

  const ledger = createPrismaLedger(prisma);
  const alertSoundDir =
    process.env.S4N_ALERT_SOUND_DIR ??
    resolve(process.env.S4N_REPO_ROOT ?? resolve(import.meta.dirname, "../../.."), "data/alert-sounds");
  const alertSounds = createAlertSoundStore(alertSoundDir);
  const donateAssetDir =
    process.env.S4N_DONATE_ASSET_DIR ??
    resolve(process.env.S4N_REPO_ROOT ?? resolve(import.meta.dirname, "../../.."), "data/donate-assets");
  const donateAssets = createDonateAssetStore(donateAssetDir);
  const donatePages = createPrismaDonatePageStore(prisma, { min: env.donationMin, max: env.donationMax });
  try {
    await secrets.discard("official.tts");
    await installations.remove("official.tts");
  } catch {
    console.warn("retired official.tts cleanup skipped");
  }
  try {
    const goals = catalog.find((plugin) => plugin.manifest.id === "official.goals");
    await forgetRetiredGoalSetting(secrets, goals?.manifest.version ?? "0.1.1");
  } catch {
    console.warn("retired goal setting cleanup skipped");
  }
  const refreshGoal = () => {
    setImmediate(() => {
      void publishGoalProgress({ ledger, secrets, installations, bus }).catch(() => undefined);
    });
  };
  bus.subscribe((event) => {
    if (event.type === "s4n.donation.succeeded") refreshGoal();
  });
  const stopExpiry = startPaymentExpiry(
    () =>
      expireDueOrders({
        now: new Date(),
        ledger,
        providers,
        secrets,
        providerStore,
        bus,
        masterKey,
      }).then(() => undefined),
    5 * 60 * 1000,
  );

  const layouts = createPrismaOverlayLayoutStore(prisma);
  const guides = createOverlayGuideHub();
  const app = createApp({
    envName: env.env,
    dashboardOrigin: env.dashboardOrigin,
    overlayOrigin: env.overlayOrigin,
    publicBaseUrl: env.publicBaseUrl,
    donationMin: env.donationMin,
    donationMax: env.donationMax,
    masterKey,
    catalog,
    providers,
    secrets,
    providerStore,
    installations,
    marketplace,
    releaseCheck,
    ledger,
    bus,
    auth,
    layouts,
    guides,
    alertSounds,
    donatePages,
    donateAssets,
    eventLog: "postgres",
    eventRetentionDays: env.eventRetentionDays,
    eventChatRetentionHours: env.eventChatRetentionHours,
    trustProxy: env.trustProxy,
    onPluginsChanged: (pluginId) => {
      void chatHost.sync();
      void twitchAlerts.sync();
      if (pluginId === "official.goals") refreshGoal();
      guides.touchAll();
    },
    onOAuthChanged: () => {
      void chatHost.sync();
      void twitchAlerts.sync();
    },
    pingDatabase: async () => {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return "up";
      } catch {
        return "down";
      }
    },
  });

  void chatHost.sync();
  void twitchAlerts.sync();
  const chatSync = setInterval(() => {
    void chatHost.sync();
    void twitchAlerts.sync();
  }, 3_000);
  chatSync.unref();
  void marketplace.ready().then(() => {
    void migratePaymentProviderCredentials({ secrets, providerStore, masterKey }).catch(() => undefined);
    void migrateTwitchAppCredentials({ secrets, providerStore, masterKey }).catch(() => undefined);
  });
  releaseCheck.start();
  const registryCheck = setInterval(() => {
    void marketplace.check();
  }, 6 * 60 * 60 * 1000);
  registryCheck.unref();

  const replayLimit = env.eventReplayLimit;
  mountOverlaySocket(app, {
    bus,
    catalog,
    replayLimit,
    tokenValid: (token) => auth.overlayTokenValid(token),
    pluginEnabled: async (pluginId) => (await installations.enabledIds()).has(pluginId),
    positionGuides: {
      guides,
      operatorForToken: (token) => auth.overlayOperatorId(token),
      readGuideSlots: async (operatorId) => {
        if (!guides.read(operatorId).showPositions) return [];
        const [stored, enabled] = await Promise.all([layouts.read(operatorId), installations.enabledIds()]);
        return viewLayout(stored, canvasPlugins(catalog), enabled).slots;
      },
    },
    readPublicSettings: async (pluginId) =>
      decorateOverlaySettings(pluginId, await secrets.readPublicSettings(pluginId), ledger),
  });
  mountDashboardSocket(app, {
    bus,
    replayLimit,
    sessionValid: async (sessionId) => {
      if (sessionId === undefined) return false;
      const found = await auth.authenticate(sessionId);
      return found !== null;
    },
  });

  const sockets = new WebSocketServer({ noServer: true });
  const server = serve(
    {
      fetch: (request, bindings) => {
        if (env.trustProxy) {
          const line = clientAccessLine(request);
          if (line !== undefined) console.log(line);
        }
        return app.fetch(env.trustProxy ? forwardedRequest(request) : request, bindings);
      },
      port: env.port,
      hostname: "0.0.0.0",
      websocket: { server: sockets },
    },
    (info) => {
      console.log(`S4N API listening on http://127.0.0.1:${info.port}`);
    },
  );

  const shutdown = () => {
    clearInterval(chatSync);
    clearInterval(registryCheck);
    stopExpiry();
    stopRetention();
    chatHost.stop();
    twitchAlerts.stop();
    void bus.close().finally(() => {
      void eventStore.close().finally(() => {
        server.close();
      });
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "S4N API failed to start");
  process.exit(1);
});
