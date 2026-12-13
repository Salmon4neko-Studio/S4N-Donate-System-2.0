import type { ChatSource, ChatSourceHost, ChatSourceSettings } from "s4n-donate-system-2.0-plugin-sdk";
import { consumeLiveChatStream, detectLiveChat, listLiveChatMessages } from "./broadcast.js";
import type { YouTubeChatAction } from "./map.js";
import { YOUTUBE_CHAT_PLUGIN_ID, manifest } from "./manifest.js";
import { backoffMs } from "./quota.js";
import { currentYouTubeAuth, writeYouTubeRuntime, type YouTubeLiveAuth } from "./runtime.js";

const STREAM_STALL_MS = 120_000;

export function createYouTubeChatSource(options?: {
  fetchImpl?: typeof fetch;
  auth?: YouTubeLiveAuth;
  now?: () => number;
}): ChatSource {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const now = options?.now ?? Date.now;
  let host: ChatSourceHost | null = null;
  let running = false;
  let video = "";
  let idleMinutes = 3;
  let liveChatId: string | null = null;
  let channelKey = "youtube";
  let pageToken: string | null = null;
  let pollWait = 5_000;
  let quotaAttempt = 0;
  let quotaReason: "quotaExceeded" | "rateLimitExceeded" = "quotaExceeded";
  let quotaUntil = 0;
  let useStream = true;
  let generation = 0;
  let wake: (() => void) | null = null;
  let streamAbort: AbortController | null = null;

  function auth(): YouTubeLiveAuth {
    return options?.auth ?? currentYouTubeAuth();
  }

  async function loop(gen: number): Promise<void> {
    while (running && generation === gen) {
      try {
        await step();
      } catch {
        writeYouTubeRuntime("error");
        await sleep(30_000);
      }
    }
  }

  async function step(): Promise<void> {
    const access = await auth().accessToken();
    if (!access.ok) {
      liveChatId = null;
      pageToken = null;
      writeYouTubeRuntime(access.reason === "unlinked" ? "unlinked" : "error");
      await sleep(5_000);
      return;
    }
    const at = now();
    if (at < quotaUntil) {
      writeYouTubeRuntime("quota");
      await sleep(Math.min(quotaUntil - at, 60_000));
      return;
    }
    if (liveChatId === null) {
      const found = await detectLiveChat(fetchImpl, access.token, video);
      if (!running) return;
      if (found.kind === "quota") {
        noteQuota(found.reason);
        return;
      }
      if (found.kind === "auth" || found.kind === "error") {
        writeYouTubeRuntime("error");
        await sleep(30_000);
        return;
      }
      if (found.kind === "offline") {
        writeYouTubeRuntime("waiting");
        await sleep(idleMinutes * 60_000);
        return;
      }
      liveChatId = found.liveChatId;
      channelKey = found.channelKey;
      pageToken = null;
      useStream = true;
      quotaAttempt = 0;
    }
    if (liveChatId === null) return;
    writeYouTubeRuntime("reading");
    if (useStream) {
      const outcome = await readStream(access.token, liveChatId, channelKey);
      if (!running) return;
      if (outcome === "quota") {
        noteQuota("quotaExceeded");
        return;
      }
      if (outcome === "auth" || outcome === "error") {
        writeYouTubeRuntime("error");
        await sleep(30_000);
        return;
      }
      if (outcome === "ended") {
        liveChatId = null;
        pageToken = null;
        writeYouTubeRuntime("waiting");
        await sleep(idleMinutes * 60_000);
        return;
      }
      useStream = false;
    }
    const chatId = liveChatId;
    const page = await listLiveChatMessages(fetchImpl, access.token, chatId, pageToken, channelKey);
    if (!running) return;
    if (page.kind === "quota") {
      noteQuota(page.reason);
      return;
    }
    if (page.kind === "auth" || page.kind === "error") {
      writeYouTubeRuntime("error");
      await sleep(30_000);
      return;
    }
    if (page.kind === "ended") {
      liveChatId = null;
      pageToken = null;
      writeYouTubeRuntime("waiting");
      await sleep(idleMinutes * 60_000);
      return;
    }
    quotaAttempt = 0;
    pageToken = page.page.nextPageToken;
    pollWait = page.page.pollingIntervalMillis;
    emit(page.page.actions);
    await sleep(pollWait);
  }

  async function readStream(token: string, chatId: string, channel: string): Promise<Awaited<ReturnType<typeof consumeLiveChatStream>>> {
    const controller = new AbortController();
    streamAbort = controller;
    let stalled: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      if (stalled !== null) clearTimeout(stalled);
      stalled = setTimeout(() => controller.abort(), STREAM_STALL_MS);
      stalled.unref?.();
    };
    arm();
    try {
      return await consumeLiveChatStream({
        fetchImpl,
        accessToken: token,
        liveChatId: chatId,
        channelKey: channel,
        signal: controller.signal,
        onPage: (page) => {
          arm();
          pollWait = page.pollingIntervalMillis;
          if (page.nextPageToken !== null) pageToken = page.nextPageToken;
          emit(page.actions);
        },
      });
    } finally {
      if (stalled !== null) clearTimeout(stalled);
      if (streamAbort === controller) streamAbort = null;
    }
  }

  function emit(actions: readonly YouTubeChatAction[]): void {
    for (const action of actions) {
      if (action.type === "message") host?.emitMessage(action.payload);
      else if (action.type === "delete") host?.emitDelete(action.payload);
      else if (action.type === "clear") host?.emitClear(action.payload);
    }
  }

  function noteQuota(reason: "quotaExceeded" | "rateLimitExceeded"): void {
    quotaReason = reason;
    quotaUntil = now() + backoffMs(reason, quotaAttempt);
    quotaAttempt += 1;
    writeYouTubeRuntime("quota");
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        wake = null;
        resolve();
      }, ms);
      timer.unref?.();
      wake = () => {
        clearTimeout(timer);
        wake = null;
        resolve();
      };
    });
  }

  return {
    pluginId: YOUTUBE_CHAT_PLUGIN_ID,
    platform: "youtube",
    start(next) {
      host = next;
      running = true;
      generation += 1;
      const gen = generation;
      void loop(gen);
    },
    stop() {
      running = false;
      generation += 1;
      liveChatId = null;
      streamAbort?.abort();
      wake?.();
      writeYouTubeRuntime("unlinked");
    },
    applySettings(next: ChatSourceSettings) {
      const rawVideo = next.publicSettings.video;
      const nextVideo = typeof rawVideo === "string" ? rawVideo : "";
      if (nextVideo !== video) {
        video = nextVideo;
        liveChatId = null;
        pageToken = null;
        useStream = true;
      }
      const minutes = next.publicSettings.idlePollMinutes;
      if (typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 2 && minutes <= 5) {
        idleMinutes = minutes;
      } else {
        const fallback = manifest.settingsSchema.properties.idlePollMinutes.default;
        idleMinutes = typeof fallback === "number" ? fallback : 3;
      }
      wake?.();
    },
  };
}
