export type TwitchPreviewKind = "subscribe" | "resub" | "gift" | "cheer";

export interface TwitchPreviewAlert {
  kind: TwitchPreviewKind;
  name: string;
  months: number | null;
  tier: string;
  count: number | null;
  bits: number | null;
  message: string;
}

const BOOLEAN_KEYS = ["subscribeEnabled", "resubEnabled", "giftEnabled", "cheerEnabled"] as const;
const INTEGER_KEYS = ["minBits", "durationMs", "volume"] as const;

export const TWITCH_ALERT_TESTS = [
  { kind: "subscribe", label: "測試新訂閱" },
  { kind: "resub", label: "測試續訂" },
  { kind: "gift", label: "測試贈訂" },
  { kind: "cheer", label: "測試小奇點" },
] as const;

export const TWITCH_PREVIEW_KINDS = [
  { kind: "subscribe", label: "新訂閱", kicker: "訂閱" },
  { kind: "resub", label: "續訂", kicker: "續訂" },
  { kind: "gift", label: "贈訂", kicker: "贈訂" },
  { kind: "cheer", label: "小奇點", kicker: "小奇點" },
] as const;

const EXIT_MOTION: Record<string, string> = {
  rise: "上升",
  fade: "淡化",
  "slide-left": "向左滑動",
  "slide-right": "向右滑動",
  bounce: "彈跳",
  scale: "縮放",
};

/** Form drafts are strings. The overlay parser wants booleans and integers. */
export function draftsToTwitchSettings(drafts: Record<string, string>): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  const booleans = new Set<string>(BOOLEAN_KEYS);
  const integers = new Set<string>(INTEGER_KEYS);
  for (const [key, value] of Object.entries(drafts)) {
    if (booleans.has(key)) {
      if (value === "true") settings[key] = true;
      else if (value === "false") settings[key] = false;
      continue;
    }
    if (integers.has(key)) {
      if (/^-?\d+$/.test(value)) settings[key] = Number(value);
      continue;
    }
    settings[key] = value;
  }
  return settings;
}

export function twitchPreviewKind(kind: TwitchPreviewKind): (typeof TWITCH_PREVIEW_KINDS)[number] {
  const found = TWITCH_PREVIEW_KINDS.find((item) => item.kind === kind);
  if (found !== undefined) return found;
  return { kind: "subscribe", label: "新訂閱", kicker: "訂閱" };
}

/** Sample values that exercise {name}, {months}, {tier}, {count}, {bits}, and {message}. */
export function twitchPreviewAlert(kind: TwitchPreviewKind): TwitchPreviewAlert {
  const base: TwitchPreviewAlert = {
    kind,
    name: "小滿",
    months: null,
    tier: "1000",
    count: null,
    bits: null,
    message: "",
  };
  if (kind === "resub") return { ...base, months: 6, tier: "2000", message: "謝謝你的實況" };
  if (kind === "gift") return { ...base, count: 5 };
  if (kind === "cheer") return { ...base, tier: "", bits: 100, message: "謝謝你的實況" };
  return base;
}

export function twitchPreviewLead(kind: TwitchPreviewKind, minBits: number): string {
  const shared = "改欄位會立刻反映。儲存後，疊層上的測試通知用同一套。";
  if (kind === "subscribe") return `範例是小滿、一級。${shared}`;
  if (kind === "resub") return `範例是小滿、6 個月、二級、「謝謝你的實況」。${shared}`;
  if (kind === "gift") return `範例是小滿、5 份、一級。${shared}`;
  return `範例是小滿、100 個小奇點、「謝謝你的實況」。少於 ${minBits} 的歡呼不會顯示，測試通知不受這欄限制。${shared}`;
}

export function twitchPreviewPaused(label: string): string {
  return `${label}目前關閉。儲存後，疊層不會播放這一則。`;
}

export function formatTwitchHold(durationMs: number): string {
  if (durationMs % 1000 === 0) return `${durationMs / 1000} 秒`;
  return `${durationMs} 毫秒`;
}

export function twitchPreviewHold(durationMs: number, exitAnimation: string): string {
  const motion = EXIT_MOTION[exitAnimation] ?? "淡化";
  return `停留 ${formatTwitchHold(durationMs)}，然後${motion}退場。`;
}

export function twitchAlertSentMessage(label: string, onCanvas: boolean): string {
  const placed = onCanvas ? "提醒會出現在 Twitch 訂閱區塊裡。" : "Twitch 訂閱提醒目前沒有放在畫布上。";
  return `已送出${label}。這筆不會進入帳本。${placed}`;
}

export function twitchAlertTestErrorMessage(error: unknown): string {
  if (isApiFailure(error) && error.status === 409) return "Twitch 訂閱提醒沒有安裝。";
  return "測試通知沒有送出。";
}

function isApiFailure(error: unknown): error is { name: string; status: number } {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "ApiError" &&
    "status" in error &&
    typeof error.status === "number"
  );
}
