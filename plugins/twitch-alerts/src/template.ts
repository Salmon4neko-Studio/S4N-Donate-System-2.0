import { isAlertMotion, isAlertSoundName, type AlertMotion } from "s4n-donate-system-2.0-plugin-alerts";
import { normalizeHexColor } from "s4n-donate-system-2.0-plugin-sdk";
import type { TwitchAlertKind } from "s4n-donate-system-2.0-events";

const CONTROL = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
const TOKEN = /\{([A-Za-z][A-Za-z0-9]*)\}/g;
const KNOWN = new Set(["name", "months", "tier", "count", "bits", "message"]);

export interface TwitchAlertAppearance {
  subscribeEnabled: boolean;
  subscribeTemplate: string;
  resubEnabled: boolean;
  resubTemplate: string;
  giftEnabled: boolean;
  giftTemplate: string;
  cheerEnabled: boolean;
  cheerTemplate: string;
  minBits: number;
  durationMs: number;
  titleColor: string;
  bodyColor: string;
  primaryColor: string;
  secondaryColor: string;
  enterAnimation: AlertMotion;
  exitAnimation: AlertMotion;
  volume: number;
  soundFile: string;
}

export const DEFAULT_TWITCH_ALERT_APPEARANCE: TwitchAlertAppearance = {
  subscribeEnabled: true,
  subscribeTemplate: "{name} 訂閱了 {tier}",
  resubEnabled: true,
  resubTemplate: "{name} 續訂 {months} 個月",
  giftEnabled: true,
  giftTemplate: "{name} 贈送了 {count} 份訂閱",
  cheerEnabled: true,
  cheerTemplate: "{name} 給了 {bits} 個小奇點",
  minBits: 1,
  durationMs: 8_000,
  titleColor: "#1a1512",
  bodyColor: "#6b5e56",
  primaryColor: "#f28500",
  secondaryColor: "#fbf8f3",
  enterAnimation: "rise",
  exitAnimation: "fade",
  volume: 80,
  soundFile: "",
};

export function parseTwitchAlertAppearance(settings: Record<string, unknown>): TwitchAlertAppearance {
  const defaults = DEFAULT_TWITCH_ALERT_APPEARANCE;
  return {
    subscribeEnabled: readBool(settings.subscribeEnabled, defaults.subscribeEnabled),
    subscribeTemplate: readTemplate(settings.subscribeTemplate, defaults.subscribeTemplate),
    resubEnabled: readBool(settings.resubEnabled, defaults.resubEnabled),
    resubTemplate: readTemplate(settings.resubTemplate, defaults.resubTemplate),
    giftEnabled: readBool(settings.giftEnabled, defaults.giftEnabled),
    giftTemplate: readTemplate(settings.giftTemplate, defaults.giftTemplate),
    cheerEnabled: readBool(settings.cheerEnabled, defaults.cheerEnabled),
    cheerTemplate: readTemplate(settings.cheerTemplate, defaults.cheerTemplate),
    minBits: readInt(settings.minBits, 1, 1_000_000, defaults.minBits),
    durationMs: readInt(settings.durationMs, 1_000, 120_000, defaults.durationMs),
    titleColor: readColor(settings.titleColor, defaults.titleColor),
    bodyColor: readColor(settings.bodyColor, defaults.bodyColor),
    primaryColor: readColor(settings.primaryColor, defaults.primaryColor),
    secondaryColor: readColor(settings.secondaryColor, defaults.secondaryColor),
    enterAnimation: readMotion(settings.enterAnimation, defaults.enterAnimation),
    exitAnimation: readMotion(settings.exitAnimation, defaults.exitAnimation),
    volume: readInt(settings.volume, 0, 100, defaults.volume),
    soundFile: typeof settings.soundFile === "string" && isAlertSoundName(settings.soundFile) ? settings.soundFile : "",
  };
}

export function tierLabel(tier: string): string {
  if (tier === "1000") return "一級";
  if (tier === "2000") return "二級";
  if (tier === "3000") return "三級";
  return visible(tier, 16);
}

export function templateFor(kind: TwitchAlertKind, appearance: TwitchAlertAppearance): string {
  if (kind === "subscribe") return appearance.subscribeTemplate;
  if (kind === "resub") return appearance.resubTemplate;
  if (kind === "gift") return appearance.giftTemplate;
  return appearance.cheerTemplate;
}

export function alertEnabled(kind: TwitchAlertKind, appearance: TwitchAlertAppearance): boolean {
  if (kind === "subscribe") return appearance.subscribeEnabled;
  if (kind === "resub") return appearance.resubEnabled;
  if (kind === "gift") return appearance.giftEnabled;
  return appearance.cheerEnabled;
}

/**
 * Plain text only. Known tokens are replaced once. Unknown `{tokens}` stay.
 * The result is never parsed as HTML.
 */
export function renderTwitchTemplate(template: string, values: Readonly<Record<string, string>>, max = 200): string {
  const rendered = visible(template, 400).replace(TOKEN, (whole, name: string) => {
    if (!KNOWN.has(name)) return whole;
    return visible(values[name] ?? "", 400);
  });
  return visible(rendered, max);
}

export function renderTwitchAlertCopy(
  alert: {
    kind: TwitchAlertKind;
    name: string;
    months: number | null;
    tier: string;
    count: number | null;
    bits: number | null;
    message: string;
  },
  appearance: TwitchAlertAppearance,
): { title: string; body: string } {
  const values = {
    name: visible(alert.name, 40),
    months: alert.months === null ? "" : String(alert.months),
    tier: tierLabel(alert.tier),
    count: alert.count === null ? "" : String(alert.count),
    bits: alert.bits === null ? "" : String(alert.bits),
    message: visible(alert.message, 200),
  };
  const title = renderTwitchTemplate(templateFor(alert.kind, appearance), values, 80);
  const body = alert.kind === "resub" || alert.kind === "cheer" ? values.message : "";
  return { title, body };
}

export function visible(value: string, max: number): string {
  return value.replace(CONTROL, "").slice(0, max);
}

function readTemplate(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const text = visible(value, 200);
  return text.length > 0 ? text : fallback;
}

function readBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return fallback;
  return value;
}

function readColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  return normalizeHexColor(value) ?? fallback;
}

function readMotion(value: unknown, fallback: AlertMotion): AlertMotion {
  return typeof value === "string" && isAlertMotion(value) ? value : fallback;
}
