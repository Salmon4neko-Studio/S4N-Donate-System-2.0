export type TwitchLinkPhase = "unlinked" | "connecting" | "connected" | "error";

export type TwitchStatusPhase = "unlinked" | "connecting" | "connected" | "error" | "disabled";

let phase: TwitchLinkPhase = "unlinked";

export function readTwitchAlertsPhase(): TwitchLinkPhase {
  return phase;
}

export function writeTwitchAlertsPhase(next: TwitchLinkPhase): void {
  phase = next;
}

/**
 * A stored Twitch account is linked even before EventSub subscribes.
 * `unlinked` is only for the case with no OAuth bundle.
 * A disabled plugin keeps the account linked and says so.
 */
export function presentTwitchLinkPhase(input: {
  linked: boolean;
  pluginEnabled: boolean;
  runtime: TwitchLinkPhase;
}): TwitchStatusPhase {
  if (!input.linked) return "unlinked";
  if (!input.pluginEnabled) return "disabled";
  if (input.runtime === "unlinked") return "connecting";
  return input.runtime;
}
