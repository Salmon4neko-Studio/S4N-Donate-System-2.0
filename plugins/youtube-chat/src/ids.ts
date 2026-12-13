import { createHash } from "node:crypto";

const MESSAGE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const USER_ID = /^[A-Za-z0-9_.:-]{1,80}$/;

/** Chat overlay accepts a short lowercase channel key, not a raw YouTube id. */
export function youtubeChannelKey(channelId: string): string {
  const cleaned = channelId.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 25);
  return cleaned.length > 0 ? cleaned : "youtube";
}

/** Stable id the overlay will accept. Longer YouTube ids are hashed. */
export function youtubeMessageId(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_.:-]/g, "");
  if (MESSAGE_ID.test(cleaned)) return cleaned;
  return `yt${createHash("sha256").update(raw).digest("hex").slice(0, 32)}`;
}

export function youtubeUserId(raw: string): string | null {
  const cleaned = raw.replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 80);
  return USER_ID.test(cleaned) ? cleaned : null;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** A bare id, or a youtube.com / youtu.be URL. Anything else is ignored. */
export function parseVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  if (VIDEO_ID.test(trimmed)) return trimmed;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter((part) => part !== "")[0] ?? "";
    return VIDEO_ID.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com") {
    const query = url.searchParams.get("v");
    if (query !== null && VIDEO_ID.test(query)) return query;
    const parts = url.pathname.split("/").filter((part) => part !== "");
    const head = parts[0];
    const id = parts[1] ?? "";
    if ((head === "live" || head === "shorts" || head === "embed") && VIDEO_ID.test(id)) return id;
  }
  return null;
}
