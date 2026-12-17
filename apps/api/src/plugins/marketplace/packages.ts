import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { digestManifest } from "./digest.js";

export const BUNDLED_PLUGIN_FILES: Record<string, string> = {
  "official.ecpay": "plugins/ecpay/s4n-plugin.json",
  "official.ecpay-atm": "plugins/ecpay-atm/s4n-plugin.json",
  "official.ecpay-cvs": "plugins/ecpay-cvs/s4n-plugin.json",
  "official.ecpay-barcode": "plugins/ecpay-barcode/s4n-plugin.json",
  "official.opay": "plugins/opay/s4n-plugin.json",
  "official.opay-atm": "plugins/opay-atm/s4n-plugin.json",
  "official.opay-cvs": "plugins/opay-cvs/s4n-plugin.json",
  "official.opay-barcode": "plugins/opay-barcode/s4n-plugin.json",
  "official.stripe-checkout": "plugins/stripe-checkout/s4n-plugin.json",
  "official.alerts": "plugins/alerts/s4n-plugin.json",
  "official.chat-overlay": "plugins/chat-overlay/s4n-plugin.json",
  "official.twitch-chat": "plugins/twitch-chat/s4n-plugin.json",
  "official.youtube-chat": "plugins/youtube-chat/s4n-plugin.json",
  "official.twitch-alerts": "plugins/twitch-alerts/s4n-plugin.json",
  "official.goals": "plugins/goals/s4n-plugin.json",
  "official.ticker": "plugins/ticker/s4n-plugin.json",
};

export function repoRoot(): string {
  const override = process.env.S4N_REPO_ROOT;
  if (override !== undefined && override.trim() !== "") return override;
  return resolve(import.meta.dirname, "../../../../../");
}

export function readBundledManifest(pluginId: string, root = repoRoot()): { version: string; digest: string } {
  const bundled = readBundledPlugin(pluginId, root);
  return { version: bundled.version, digest: bundled.digest };
}

export function readBundledPlugin(
  pluginId: string,
  root = repoRoot(),
): { version: string; digest: string; permissions: string[] } {
  const relative = BUNDLED_PLUGIN_FILES[pluginId];
  if (relative === undefined) throw new Error("not bundled");
  const parsed = JSON.parse(readFileSync(resolve(root, relative), "utf8")) as {
    version?: unknown;
    permissions?: unknown;
  };
  if (typeof parsed.version !== "string") throw new Error("manifest version");
  const permissions = Array.isArray(parsed.permissions)
    ? parsed.permissions.filter((item): item is string => typeof item === "string")
    : [];
  return { version: parsed.version, digest: digestManifest(parsed), permissions };
}
