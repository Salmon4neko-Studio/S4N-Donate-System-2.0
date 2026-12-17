import type { TwitchPreviewKind } from "@/lib/twitch-alert-preview";
import { api } from "@/lib/api";

export async function sendTestTwitchAlert(kind: TwitchPreviewKind): Promise<void> {
  await api("/api/plugins/official.twitch-alerts/test", {
    method: "POST",
    body: JSON.stringify({ kind }),
  });
}
