export type YouTubeLimitReason = "quotaExceeded" | "rateLimitExceeded" | "liveChatEnded" | "liveChatNotFound";

/** Reads `error.errors[].reason` without logging the body. */
export function youtubeFailure(body: unknown): YouTubeLimitReason | null {
  if (!isRecord(body) || !isRecord(body.error) || !Array.isArray(body.error.errors)) return null;
  for (const item of body.error.errors) {
    if (!isRecord(item) || typeof item.reason !== "string") continue;
    if (
      item.reason === "quotaExceeded" ||
      item.reason === "rateLimitExceeded" ||
      item.reason === "liveChatEnded" ||
      item.reason === "liveChatNotFound"
    ) {
      return item.reason;
    }
  }
  return null;
}

/**
 * Daily quota resets at midnight Pacific time, so a quota miss waits minutes, then hours.
 * A rate limit waits less. Both are capped so a stuck loop cannot sleep for a day.
 */
export function backoffMs(reason: "quotaExceeded" | "rateLimitExceeded", attempt: number): number {
  const step = Math.min(Math.max(0, Math.floor(attempt)), 8);
  if (reason === "rateLimitExceeded") return Math.min(15_000 * 2 ** step, 5 * 60_000);
  return Math.min(5 * 60_000 * 2 ** step, 6 * 60 * 60_000);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
