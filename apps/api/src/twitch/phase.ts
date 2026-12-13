export type TwitchLinkPhase = "unlinked" | "connected" | "error";

let phase: TwitchLinkPhase = "unlinked";

export function readTwitchAlertsPhase(): TwitchLinkPhase {
  return phase;
}

export function writeTwitchAlertsPhase(next: TwitchLinkPhase): void {
  phase = next;
}
