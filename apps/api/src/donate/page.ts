import { normalizeHexColor } from "s4n-donate-system-2.0-plugin-sdk";
import type { DonationLimits } from "../payments/plan.js";
import { donateAssetPath, isDonateAssetName } from "./assets.js";

export const DEFAULT_DONATE_TITLE = "送給這位創作者";
export const DEFAULT_DONATE_BIO =
  "選擇付款方式後，會先在伺服器建立訂單，再前往綠界、歐付寶或 Stripe。信用卡與 Stripe 會立刻請款；ATM、超商代碼與超商條碼會先取得繳費資訊。顯示名稱和留言只當文字保存，不會送給金流。";
export const DEFAULT_ACCENT = "#f28500";
export const DEFAULT_PRESETS = [50, 100, 300, 500, 1000] as const;

export const TITLE_MAX = 60;
export const SITE_NAME_MAX = 60;
export const BIO_MAX = 400;
export const SOCIAL_MAX = 8;
export const LABEL_MAX = 24;
export const PRESET_MAX = 6;
export const URL_MAX = 300;

export const SOCIAL_PLATFORMS = ["twitch", "youtube", "x", "instagram", "facebook", "discord", "website"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

const PLATFORM_SET = new Set<string>(SOCIAL_PLATFORMS);
const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
const CONTROLS = /[\u0000-\u001F\u007F]/;
const CONTROLS_EXCEPT_NEWLINE = /[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/;
const WHITE = "#ffffff";
const INK = "#1a1512";

export interface SocialLink {
  platform: SocialPlatform;
  label: string;
  url: string;
}

export type BackgroundKind = "theme" | "color" | "image";

export interface DonatePageRecord {
  title: string;
  /** Plain text. Null means the public page keeps its built-in document title. */
  siteName: string | null;
  bio: string;
  accentColor: string;
  backgroundKind: BackgroundKind;
  backgroundColor: string;
  bannerFile: string | null;
  avatarFile: string | null;
  backgroundFile: string | null;
  socialLinks: SocialLink[];
  presetAmounts: number[];
  minAmount: number;
}

export interface PublicDonatePage {
  title: string;
  siteName: string | null;
  bio: string;
  accentColor: string;
  accentText: typeof WHITE | typeof INK;
  background: { kind: "theme" } | { kind: "color"; color: string } | { kind: "image"; url: string };
  bannerUrl: string | null;
  avatarUrl: string | null;
  socialLinks: SocialLink[];
  presetAmounts: number[];
  minAmount: number;
  maxAmount: number;
}

export interface DonatePageEditor {
  title: string;
  siteName: string;
  bio: string;
  accentColor: string;
  accentText: typeof WHITE | typeof INK;
  backgroundKind: BackgroundKind;
  backgroundColor: string;
  bannerUrl: string | null;
  avatarUrl: string | null;
  backgroundUrl: string | null;
  socialLinks: SocialLink[];
  presetAmounts: number[];
  minAmount: number;
  floor: number;
  ceiling: number;
}

export function defaultDonatePage(bounds: DonationLimits): DonatePageRecord {
  return {
    title: DEFAULT_DONATE_TITLE,
    siteName: null,
    bio: DEFAULT_DONATE_BIO,
    accentColor: DEFAULT_ACCENT,
    backgroundKind: "theme",
    backgroundColor: "",
    bannerFile: null,
    avatarFile: null,
    backgroundFile: null,
    socialLinks: [],
    presetAmounts: DEFAULT_PRESETS.filter((amount) => amount >= bounds.min && amount <= bounds.max),
    minAmount: bounds.min,
  };
}

/** Page minimum cannot undercut the provider floor already enforced by the API. */
export function effectiveDonationLimits(record: DonatePageRecord | null, bounds: DonationLimits): DonationLimits {
  if (record === null || !Number.isSafeInteger(record.minAmount)) return bounds;
  const min = Math.min(bounds.max, Math.max(bounds.min, record.minAmount));
  return { min, max: bounds.max };
}

/**
 * `#f28500` stays white because that pair is the accepted default.
 * Every other accent picks whichever of white or ink has the higher contrast.
 */
export function accentForeground(hex: string): typeof WHITE | typeof INK {
  const color = normalizeHexColor(hex) ?? DEFAULT_ACCENT;
  if (color === DEFAULT_ACCENT) return WHITE;
  return contrastRatio(color, WHITE) >= contrastRatio(color, INK) ? WHITE : INK;
}

export function amountBelowMinimumMessage(value: unknown, limits: DonationLimits): string | null {
  if (!isRecord(value)) return null;
  const amount = value.amountMinor;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount >= limits.min) return null;
  return `金額不可低於最低贊助金額 ${limits.min} 元。`;
}

export function donatePageMessage(issue: string, bounds: DonationLimits): string {
  switch (issue) {
    case "title_invalid":
      return `標題請填 1 到 ${TITLE_MAX} 個字，不要換行。`;
    case "site_name_invalid":
      return `網站名稱請在 ${SITE_NAME_MAX} 個字以內，不要換行。`;
    case "bio_invalid":
      return `簡介請在 ${BIO_MAX} 個字以內。可以換行，不能放控制字元。`;
    case "accent_invalid":
      return "主題色請用 #RGB 或 #RRGGBB。";
    case "background_invalid":
      return "背景請選預設、純色，或已上傳的圖片。純色請用色碼。";
    case "background_image_required":
      return "要改用圖片背景，請先上傳圖片。";
    case "social_invalid":
      return "社群連結的平台要在清單裡，網址只能是 https，而且不能帶帳號。";
    case "min_below_provider":
      return `最低金額不可低於金流下限 ${bounds.min} 元。`;
    case "min_amount_invalid":
      return `最低金額要是 ${bounds.min} 到 ${bounds.max} 之間的整數元。`;
    case "presets_invalid":
      return `預設金額最多 ${PRESET_MAX} 個，而且要是介於最低金額與 ${bounds.max} 元之間的正整數。`;
    default:
      return "這份贊助頁設定不正確。";
  }
}

export function validateDonatePageUpdate(
  value: unknown,
  current: DonatePageRecord | null,
  bounds: DonationLimits,
): { ok: true; value: DonatePageRecord } | { ok: false; issue: string } {
  if (!isRecord(value)) return { ok: false, issue: "title_invalid" };
  const base = current ?? defaultDonatePage(bounds);
  const title = typeof value.title === "string" ? normalizeTitle(value.title) : null;
  if (title === null) return { ok: false, issue: "title_invalid" };
  const siteName = readSiteName(value.siteName, base.siteName);
  if (siteName === undefined) return { ok: false, issue: "site_name_invalid" };
  const bio = typeof value.bio === "string" ? normalizeBio(value.bio) : null;
  if (bio === null) return { ok: false, issue: "bio_invalid" };
  const accentColor = typeof value.accentColor === "string" ? normalizeHexColor(value.accentColor) : null;
  if (accentColor === null) return { ok: false, issue: "accent_invalid" };
  const background = readBackground(value, base.backgroundFile !== null);
  if ("issue" in background) return { ok: false, issue: background.issue };
  const socialLinks = readSocial(value.socialLinks);
  if (socialLinks === null) return { ok: false, issue: "social_invalid" };
  const minAmount = readMinimum(value.minAmount, bounds);
  if (!minAmount.ok) return { ok: false, issue: minAmount.issue };
  const presetAmounts = readPresets(value.presetAmounts, minAmount.min, bounds.max);
  if (presetAmounts === null) return { ok: false, issue: "presets_invalid" };
  return {
    ok: true,
    value: {
      title,
      siteName,
      bio,
      accentColor,
      backgroundKind: background.kind,
      backgroundColor: background.color,
      bannerFile: safeFile(base.bannerFile),
      avatarFile: safeFile(base.avatarFile),
      backgroundFile: safeFile(base.backgroundFile),
      socialLinks,
      presetAmounts,
      minAmount: minAmount.min,
    },
  };
}

export function parseStoredDonatePage(row: {
  title: string;
  siteName?: string | null;
  bio: string;
  accentColor: string;
  backgroundKind: string;
  backgroundColor: string;
  bannerFile: string | null;
  avatarFile: string | null;
  backgroundFile: string | null;
  socialLinks: unknown;
  presetAmounts: unknown;
  minAmount: number;
}, bounds: DonationLimits): DonatePageRecord {
  const defaults = defaultDonatePage(bounds);
  const title = normalizeTitle(row.title) ?? defaults.title;
  const siteName = normalizeSiteName(row.siteName);
  const bio = normalizeBio(row.bio) ?? defaults.bio;
  const accentColor = normalizeHexColor(row.accentColor) ?? defaults.accentColor;
  const backgroundFile = safeFile(row.backgroundFile);
  const kind = readKind(row.backgroundKind, backgroundFile !== null);
  const color = normalizeHexColor(row.backgroundColor) ?? "";
  const backgroundKind = kind === "image" && backgroundFile === null ? "theme" : kind === "color" && color === "" ? "theme" : kind;
  const minAmount = readMinimum(row.minAmount, { min: 1, max: bounds.max });
  const configuredMin = minAmount.ok ? minAmount.min : defaults.minAmount;
  const presets = readPresets(row.presetAmounts, 1, bounds.max) ?? defaults.presetAmounts;
  return {
    title,
    siteName,
    bio,
    accentColor,
    backgroundKind,
    backgroundColor: backgroundKind === "color" ? color : color,
    bannerFile: safeFile(row.bannerFile),
    avatarFile: safeFile(row.avatarFile),
    backgroundFile,
    socialLinks: readSocial(row.socialLinks) ?? [],
    presetAmounts: presets,
    minAmount: configuredMin,
  };
}

export function presentDonatePage(record: DonatePageRecord, bounds: DonationLimits): PublicDonatePage {
  const limits = effectiveDonationLimits(record, bounds);
  const accentColor = normalizeHexColor(record.accentColor) ?? DEFAULT_ACCENT;
  return {
    title: record.title,
    siteName: record.siteName,
    bio: record.bio,
    accentColor,
    accentText: accentForeground(accentColor),
    background: presentBackground(record),
    bannerUrl: donateAssetPath(record.bannerFile),
    avatarUrl: donateAssetPath(record.avatarFile),
    socialLinks: record.socialLinks,
    presetAmounts: record.presetAmounts.filter((amount) => amount >= limits.min && amount <= limits.max),
    minAmount: limits.min,
    maxAmount: limits.max,
  };
}

export function presentDonateEditor(record: DonatePageRecord, bounds: DonationLimits): DonatePageEditor {
  const limits = effectiveDonationLimits(record, bounds);
  const accentColor = normalizeHexColor(record.accentColor) ?? DEFAULT_ACCENT;
  return {
    title: record.title,
    siteName: record.siteName ?? "",
    bio: record.bio,
    accentColor,
    accentText: accentForeground(accentColor),
    backgroundKind: presentBackground(record).kind,
    backgroundColor: normalizeHexColor(record.backgroundColor) ?? "",
    bannerUrl: donateAssetPath(record.bannerFile),
    avatarUrl: donateAssetPath(record.avatarFile),
    backgroundUrl: donateAssetPath(record.backgroundFile),
    socialLinks: record.socialLinks,
    presetAmounts: record.presetAmounts.filter((amount) => amount >= limits.min && amount <= limits.max),
    minAmount: limits.min,
    floor: bounds.min,
    ceiling: bounds.max,
  };
}

export function withAssetFile(
  current: DonatePageRecord | null,
  bounds: DonationLimits,
  slot: "banner" | "avatar" | "background",
  name: string | null,
): DonatePageRecord {
  const base = current ?? defaultDonatePage(bounds);
  const file = safeFile(name);
  if (slot === "banner") return { ...base, bannerFile: file };
  if (slot === "avatar") return { ...base, avatarFile: file };
  if (file !== null) return { ...base, backgroundFile: file, backgroundKind: "image" };
  const kind = base.backgroundKind === "image" ? (normalizeHexColor(base.backgroundColor) === null ? "theme" : "color") : base.backgroundKind;
  return { ...base, backgroundFile: null, backgroundKind: kind };
}

function presentBackground(record: DonatePageRecord): PublicDonatePage["background"] {
  if (record.backgroundKind === "image") {
    const url = donateAssetPath(record.backgroundFile);
    if (url !== null) return { kind: "image", url };
  }
  const color = normalizeHexColor(record.backgroundColor);
  if (record.backgroundKind === "color" && color !== null) return { kind: "color", color };
  return { kind: "theme" };
}

function readBackground(
  value: Record<string, unknown>,
  hasImage: boolean,
): { kind: BackgroundKind; color: string } | { issue: string } {
  const kind = value.backgroundKind;
  const color = typeof value.backgroundColor === "string" ? normalizeHexColor(value.backgroundColor) ?? "" : "";
  if (kind === "theme") return { kind: "theme", color };
  if (kind === "color") {
    if (color === "") return { issue: "background_invalid" };
    return { kind: "color", color };
  }
  if (kind === "image") {
    if (!hasImage) return { issue: "background_image_required" };
    return { kind: "image", color };
  }
  return { issue: "background_invalid" };
}

function readKind(value: string, hasImage: boolean): BackgroundKind {
  if (value === "color") return "color";
  if (value === "image" && hasImage) return "image";
  return "theme";
}

function readMinimum(
  value: unknown,
  bounds: DonationLimits,
): { ok: true; min: number } | { ok: false; issue: "min_below_provider" | "min_amount_invalid" } {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value > bounds.max) {
    return { ok: false, issue: "min_amount_invalid" };
  }
  if (value < bounds.min) {
    return { ok: false, issue: value >= 1 ? "min_below_provider" : "min_amount_invalid" };
  }
  return { ok: true, min: value };
}

function readPresets(value: unknown, min: number, max: number): number[] | null {
  if (!Array.isArray(value) || value.length > PRESET_MAX) return null;
  const seen = new Set<number>();
  for (const item of value) {
    if (typeof item !== "number" || !Number.isSafeInteger(item) || item < min || item > max) return null;
    seen.add(item);
  }
  return [...seen].sort((left, right) => left - right);
}

function readSocial(value: unknown): SocialLink[] | null {
  if (!Array.isArray(value) || value.length > SOCIAL_MAX) return null;
  const links: SocialLink[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.platform !== "string" || !PLATFORM_SET.has(item.platform)) return null;
    if (typeof item.label !== "string" || typeof item.url !== "string") return null;
    const label = normalizeLabel(item.label);
    const url = normalizeHttpsUrl(item.url);
    if (label === null || url === null) return null;
    links.push({ platform: item.platform as SocialPlatform, label, url });
  }
  return links;
}

/** `undefined` means the value is not acceptable. A missing field keeps `current`. */
function readSiteName(value: unknown, current: string | null): string | null | undefined {
  if (value === undefined) return current;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text === "") return null;
  if (text.length > SITE_NAME_MAX || CONTROLS.test(text) || BIDI.test(text)) return undefined;
  return text;
}

function normalizeSiteName(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = value.trim();
  if (text === "" || text.length > SITE_NAME_MAX || CONTROLS.test(text) || BIDI.test(text)) return null;
  return text;
}

function normalizeTitle(value: string): string | null {
  const text = value.trim();
  if (text.length < 1 || text.length > TITLE_MAX || CONTROLS.test(text) || BIDI.test(text)) return null;
  return text;
}

function normalizeBio(value: string): string | null {
  const text = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (text.length > BIO_MAX || CONTROLS_EXCEPT_NEWLINE.test(text) || BIDI.test(text)) return null;
  return text;
}

function normalizeLabel(value: string): string | null {
  const text = value.trim();
  if (text.length < 1 || text.length > LABEL_MAX || CONTROLS.test(text) || BIDI.test(text)) return null;
  return text;
}

export function normalizeHttpsUrl(value: string): string | null {
  if (value.length > URL_MAX || /\s/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
  if (url.port !== "" || !url.hostname.includes(".")) return null;
  return url.href;
}

function safeFile(name: string | null): string | null {
  return name !== null && isDonateAssetName(name) ? name : null;
}

function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function relativeLuminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
    const unit = channel / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
