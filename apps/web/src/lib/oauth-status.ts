export const OAUTH_PHASE_LABEL: Record<string, string> = {
  unlinked: "未連結",
  waiting: "等待直播",
  reading: "讀取中",
  quota: "用量已達上限",
  error: "錯誤",
  connected: "已連結",
  connecting: "連線中",
  disabled: "已連結（外掛未啟用）",
};

export function oauthPhaseLabel(phase: string): string {
  return OAUTH_PHASE_LABEL[phase] ?? "錯誤";
}

/** How many times to re-read Twitch status while EventSub is still subscribing. */
export const TWITCH_STATUS_POLL_MS = 2_000;
export const TWITCH_STATUS_POLL_LIMIT = 6;

export function twitchStatusShouldPoll(provider: string, phase: string | undefined, completed: number): boolean {
  return provider === "twitch" && phase === "connecting" && completed < TWITCH_STATUS_POLL_LIMIT;
}
