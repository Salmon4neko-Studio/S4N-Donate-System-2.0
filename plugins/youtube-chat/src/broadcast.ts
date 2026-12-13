import { parseVideoId, youtubeChannelKey } from "./ids.js";
import { mapLiveChatMessage, type YouTubeChatAction } from "./map.js";
import { youtubeFailure } from "./quota.js";

const BROADCASTS = "https://www.googleapis.com/youtube/v3/liveBroadcasts";
const VIDEOS = "https://www.googleapis.com/youtube/v3/videos";
const MESSAGES = "https://www.googleapis.com/youtube/v3/liveChat/messages";
const STREAM = "https://www.googleapis.com/youtube/v3/liveChat/messages/stream";

export type YouTubeProbe =
  | { kind: "live"; liveChatId: string; channelKey: string }
  | { kind: "offline" }
  | { kind: "quota"; reason: "quotaExceeded" | "rateLimitExceeded" }
  | { kind: "auth" }
  | { kind: "error" };

export interface LiveChatPage {
  actions: YouTubeChatAction[];
  nextPageToken: string | null;
  pollingIntervalMillis: number;
}

export type YouTubePull =
  | { kind: "page"; page: LiveChatPage }
  | { kind: "quota"; reason: "quotaExceeded" | "rateLimitExceeded" }
  | { kind: "auth" }
  | { kind: "ended" }
  | { kind: "error" };

/**
 * `liveBroadcasts.list` costs 1 quota unit. `videos.list` costs 1.
 * A manual video id skips the mine=true lookup.
 */
export async function detectLiveChat(
  fetchImpl: typeof fetch,
  accessToken: string,
  videoField: string,
): Promise<YouTubeProbe> {
  const videoId = parseVideoId(videoField);
  if (videoField.trim() !== "" && videoId === null) return { kind: "offline" };
  const url = new URL(videoId === null ? BROADCASTS : VIDEOS);
  url.searchParams.set("part", videoId === null ? "snippet,status" : "snippet,liveStreamingDetails");
  if (videoId === null) {
    url.searchParams.set("mine", "true");
    url.searchParams.set("broadcastStatus", "active");
    url.searchParams.set("maxResults", "5");
  } else {
    url.searchParams.set("id", videoId);
  }
  const response = await fetchImpl(url, { headers: authHeaders(accessToken) });
  const body = await readJson(response);
  const failure = classify(response.status, body);
  if (failure !== null) return failure;
  return videoId === null ? readBroadcastList(body) : readVideo(body);
}

/**
 * `liveChatMessages.list` costs 5 quota units.
 * Callers must wait at least `pollingIntervalMillis` before the next call.
 */
export async function listLiveChatMessages(
  fetchImpl: typeof fetch,
  accessToken: string,
  liveChatId: string,
  pageToken: string | null,
  channelKey: string,
): Promise<YouTubePull> {
  const url = new URL(MESSAGES);
  url.searchParams.set("part", "snippet,authorDetails");
  url.searchParams.set("liveChatId", liveChatId);
  url.searchParams.set("maxResults", "200");
  if (pageToken !== null && pageToken !== "") url.searchParams.set("pageToken", pageToken);
  const response = await fetchImpl(url, { headers: authHeaders(accessToken) });
  const body = await readJson(response);
  const failure = asPullFailure(response.status, body);
  if (failure !== null) return failure;
  return { kind: "page", page: readPage(body, channelKey) };
}

export type StreamOutcome = "closed" | "fallback" | "quota" | "auth" | "ended" | "error";

/**
 * `liveChatMessages.streamList` is one long HTTP response.
 * A status YouTube does not stream, or a body that never starts, falls back to list.
 */
export async function consumeLiveChatStream(options: {
  fetchImpl: typeof fetch;
  accessToken: string;
  liveChatId: string;
  signal: AbortSignal;
  channelKey: string;
  onPage: (page: LiveChatPage) => void;
}): Promise<StreamOutcome> {
  const url = new URL(STREAM);
  url.searchParams.set("part", "snippet,authorDetails");
  url.searchParams.set("liveChatId", options.liveChatId);
  url.searchParams.set("maxResults", "200");
  let response: Response;
  try {
    response = await options.fetchImpl(url, { headers: authHeaders(options.accessToken), signal: options.signal });
  } catch {
    if (options.signal.aborted) return "closed";
    return "fallback";
  }
  if (response.status === 400 || response.status === 404 || response.status === 405) return "fallback";
  const prelude = response.ok ? null : await readJson(response);
  if (!response.ok) {
    const failure = classify(response.status, prelude);
    if (failure?.kind === "quota") return "quota";
    if (failure?.kind === "auth") return "auth";
    if (failure?.kind === "offline") return "ended";
    return "fallback";
  }
  if (response.body === null) return "fallback";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawObject = false;
  while (!options.signal.aborted) {
    let chunk: { done: boolean; value?: Uint8Array };
    try {
      chunk = await reader.read();
    } catch {
      return options.signal.aborted ? "closed" : sawObject ? "closed" : "fallback";
    }
    if (chunk.done) return sawObject ? "closed" : "fallback";
    buffer += decoder.decode(chunk.value, { stream: true });
    const parsed = pushJsonObjects(buffer);
    buffer = parsed.rest;
    for (const item of parsed.objects) {
      sawObject = true;
      const failure = youtubeFailure(item);
      if (failure === "quotaExceeded" || failure === "rateLimitExceeded") return "quota";
      if (failure === "liveChatEnded" || failure === "liveChatNotFound") return "ended";
      options.onPage(readPage(item, options.channelKey));
    }
    if (buffer.length > 1_000_000) buffer = buffer.slice(-200_000);
  }
  return "closed";
}

export function pushJsonObjects(buffer: string): { objects: unknown[]; rest: string } {
  const objects: unknown[] = [];
  let rest = buffer;
  while (rest.length > 0) {
    const start = rest.indexOf("{");
    if (start === -1) return { objects, rest: "" };
    const end = endOfObject(rest, start);
    if (end === -1) return { objects, rest: rest.slice(start) };
    try {
      objects.push(JSON.parse(rest.slice(start, end + 1)) as unknown);
    } catch {
      // Skip a broken slice and keep scanning.
    }
    rest = rest.slice(end + 1);
  }
  return { objects, rest };
}

export function readBroadcastList(body: unknown): YouTubeProbe {
  if (!isRecord(body) || !Array.isArray(body.items)) return { kind: "offline" };
  for (const item of body.items) {
    if (!isRecord(item) || !isRecord(item.snippet)) continue;
    const liveChatId = item.snippet.liveChatId;
    if (typeof liveChatId !== "string" || liveChatId.trim() === "") continue;
    const channelId = typeof item.snippet.channelId === "string" ? item.snippet.channelId : "";
    return { kind: "live", liveChatId, channelKey: youtubeChannelKey(channelId) };
  }
  return { kind: "offline" };
}

export function readVideo(body: unknown): YouTubeProbe {
  if (!isRecord(body) || !Array.isArray(body.items) || body.items.length === 0) return { kind: "offline" };
  const item = body.items[0];
  if (!isRecord(item)) return { kind: "offline" };
  const details = isRecord(item.liveStreamingDetails) ? item.liveStreamingDetails : null;
  const liveChatId = details?.activeLiveChatId;
  if (typeof liveChatId !== "string" || liveChatId.trim() === "") return { kind: "offline" };
  const snippet = isRecord(item.snippet) ? item.snippet : null;
  const channelId = typeof snippet?.channelId === "string" ? snippet.channelId : "";
  return { kind: "live", liveChatId, channelKey: youtubeChannelKey(channelId) };
}

export function readPage(body: unknown, channelKey: string): LiveChatPage {
  const actions: YouTubeChatAction[] = [];
  if (isRecord(body) && Array.isArray(body.items)) {
    for (const item of body.items) actions.push(mapLiveChatMessage(item, channelKey));
  }
  const token = isRecord(body) && typeof body.nextPageToken === "string" ? body.nextPageToken : null;
  const interval = isRecord(body) ? body.pollingIntervalMillis : undefined;
  return {
    actions,
    nextPageToken: token,
    pollingIntervalMillis: clampPoll(interval),
  };
}

/** YouTube asks the caller to wait. Ignore a missing or absurd value. */
export function clampPoll(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 5_000;
  return Math.min(120_000, Math.max(1_000, Math.round(value)));
}

function asPullFailure(status: number, body: unknown): YouTubePull | null {
  const failure = classify(status, body);
  if (failure === null) return null;
  if (failure.kind === "offline") return { kind: "ended" };
  if (failure.kind === "live") return { kind: "error" };
  return failure;
}

function classify(status: number, body: unknown): YouTubeProbe | null {
  if (status === 401) return { kind: "auth" };
  const reason = youtubeFailure(body);
  if (reason === "quotaExceeded" || reason === "rateLimitExceeded") return { kind: "quota", reason };
  if (reason === "liveChatEnded" || reason === "liveChatNotFound") return { kind: "offline" };
  if (status === 204) return { kind: "offline" };
  if (status >= 200 && status < 300) return null;
  return { kind: "error" };
}

function authHeaders(accessToken: string): Headers {
  return new Headers({ authorization: `Bearer ${accessToken}`, accept: "application/json" });
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function endOfObject(value: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let index = start; index < value.length; index += 1) {
    const char = value[index];
    if (inString) {
      if (escape) escape = false;
      else if (char === "\\") escape = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
