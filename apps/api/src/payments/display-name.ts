import type { SecretStore } from "../plugins/settings.js";

export const DISPLAY_NAME_MAX = 40;
export const DISPLAY_NAME_KEY = "displayName";

const CONTROL = /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/;

/** Empty or whitespace clears the override. A too-long or non-plain value is rejected. */
export function parseDisplayName(value: unknown): { ok: true; value: string | null } | { ok: false } {
  if (typeof value !== "string") return { ok: false };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: true, value: null };
  if (trimmed.length > DISPLAY_NAME_MAX || CONTROL.test(trimmed)) return { ok: false };
  return { ok: true, value: trimmed };
}

export function parseDisplayNameMap(
  methodIds: readonly string[],
  value: unknown,
): Record<string, string | null> | null {
  if (!isRecord(value)) return null;
  const allowed = new Set(methodIds);
  const output: Record<string, string | null> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!allowed.has(key)) return null;
    const parsed = parseDisplayName(item);
    if (!parsed.ok) return null;
    output[key] = parsed.value;
  }
  return output;
}

export function effectiveMethodName(defaultName: string, displayName: string | null): string {
  return displayName === null || displayName.trim() === "" ? defaultName : displayName;
}

export async function readStoredDisplayName(secrets: SecretStore, pluginId: string): Promise<string | null> {
  try {
    const settings = await secrets.readPublicSettings(pluginId);
    const parsed = parseDisplayName(settings[DISPLAY_NAME_KEY] ?? "");
    if (!parsed.ok || parsed.value === null) return null;
    return parsed.value;
  } catch {
    return null;
  }
}

export async function writeStoredDisplayName(
  secrets: SecretStore,
  pluginId: string,
  version: string,
  displayName: string | null,
): Promise<void> {
  let current: Record<string, string | number | boolean> = {};
  try {
    current = await secrets.readPublicSettings(pluginId);
  } catch {
    current = {};
  }
  const publicSettings = { ...current };
  if (displayName === null) delete publicSettings[DISPLAY_NAME_KEY];
  else publicSettings[DISPLAY_NAME_KEY] = displayName;
  await secrets.write(pluginId, { version, publicSettings, secrets: {} });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
