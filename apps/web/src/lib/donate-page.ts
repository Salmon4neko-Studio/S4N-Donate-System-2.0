import type { CSSProperties } from "react";
import { normalizeHexColor } from "s4n-donate-system-2.0-plugin-sdk";

export { DEFAULT_DOCUMENT_TITLE, donateDocumentTitle } from "./donate-document";

export const DEFAULT_DONATE_TITLE = "送給這位創作者";
export const DEFAULT_DONATE_BIO =
  "選擇付款方式後，會先在伺服器建立訂單，再前往綠界、歐付寶或 Stripe。信用卡與 Stripe 會立刻請款；ATM、超商代碼與超商條碼會先取得繳費資訊。顯示名稱和留言只當文字保存，不會送給金流。";
export const DEFAULT_ACCENT = "#f28500";
export const DEFAULT_PRESETS = [50, 100, 300, 500, 1000];

export const SOCIAL_PLATFORMS = [
  { id: "twitch", label: "Twitch" },
  { id: "youtube", label: "YouTube" },
  { id: "x", label: "X" },
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "discord", label: "Discord" },
  { id: "website", label: "網站" },
] as const;

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]["id"];

export interface SocialLink {
  platform: SocialPlatform;
  label: string;
  url: string;
}

export type BackgroundKind = "theme" | "color" | "image";

export interface DonateBackground {
  kind: "theme" | "color" | "image";
  color?: string;
  url?: string;
}

export interface DonateLook {
  title: string;
  siteName?: string | null;
  bio: string;
  accentColor: string;
  accentText: "#ffffff" | "#1a1512";
  background: DonateBackground;
  bannerUrl: string | null;
  avatarUrl: string | null;
  socialLinks: SocialLink[];
}

export interface DonatePageEditor {
  title: string;
  siteName: string;
  bio: string;
  accentColor: string;
  accentText: "#ffffff" | "#1a1512";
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

const WHITE = "#ffffff" as const;
const INK = "#1a1512" as const;
const ASSET_PATH = /^\/api\/donate\/assets\/[a-f0-9]{32}\.(png|jpg|webp)$/;

/** Keep in step with apps/api/src/donate/page.ts. Default orange stays white. */
export function accentForeground(hex: string): typeof WHITE | typeof INK {
  const color = normalizeHexColor(hex) ?? DEFAULT_ACCENT;
  if (color === DEFAULT_ACCENT) return WHITE;
  return contrastRatio(color, WHITE) >= contrastRatio(color, INK) ? WHITE : INK;
}

export function isAssetPath(value: string | null): value is string {
  return value !== null && ASSET_PATH.test(value);
}

export function safeHttps(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
    return url.href;
  } catch {
    return null;
  }
}

export function donateBackgroundStyle(background: DonateBackground): CSSProperties | undefined {
  if (background.kind === "color" && background.color !== undefined && normalizeHexColor(background.color) !== null) {
    return { background: background.color };
  }
  if (background.kind === "image" && background.url !== undefined && isAssetPath(background.url)) {
    return {
      backgroundColor: "var(--s4n-color-paper)",
      backgroundImage: `url("${background.url}")`,
      backgroundSize: "cover",
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
    };
  }
  return undefined;
}

export function accentStyle(accentColor: string, accentText: string): CSSProperties {
  return {
    "--s4n-donate-accent": accentColor,
    "--s4n-donate-accent-text": accentText,
  } as CSSProperties;
}

export function emptyEditor(floor = 30, ceiling = 20_000): DonatePageEditor {
  return {
    title: DEFAULT_DONATE_TITLE,
    siteName: "",
    bio: DEFAULT_DONATE_BIO,
    accentColor: DEFAULT_ACCENT,
    accentText: WHITE,
    backgroundKind: "theme",
    backgroundColor: "",
    bannerUrl: null,
    avatarUrl: null,
    backgroundUrl: null,
    socialLinks: [],
    presetAmounts: DEFAULT_PRESETS.filter((amount) => amount >= floor && amount <= ceiling),
    minAmount: floor,
    floor,
    ceiling,
  };
}

export function lookFromEditor(editor: DonatePageEditor): DonateLook {
  const accentColor = normalizeHexColor(editor.accentColor) ?? DEFAULT_ACCENT;
  const links = editor.socialLinks.flatMap((link) => {
    const url = safeHttps(link.url);
    const label = link.label.trim();
    if (url === null || label === "") return [];
    return [{ platform: link.platform, label, url }];
  });
  return {
    title: editor.title.trim() === "" ? DEFAULT_DONATE_TITLE : editor.title,
    siteName: (editor.siteName ?? "").trim() === "" ? null : editor.siteName.trim(),
    bio: editor.bio,
    accentColor,
    accentText: accentForeground(accentColor),
    background: backgroundOf(editor),
    bannerUrl: isAssetPath(editor.bannerUrl) ? editor.bannerUrl : null,
    avatarUrl: isAssetPath(editor.avatarUrl) ? editor.avatarUrl : null,
    socialLinks: links,
  };
}

function backgroundOf(editor: DonatePageEditor): DonateBackground {
  if (editor.backgroundKind === "image" && isAssetPath(editor.backgroundUrl)) {
    return { kind: "image", url: editor.backgroundUrl };
  }
  const color = normalizeHexColor(editor.backgroundColor);
  if (editor.backgroundKind === "color" && color !== null) return { kind: "color", color };
  return { kind: "theme" };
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
