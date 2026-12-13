import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseManifest } from "s4n-donate-system-2.0-plugin-sdk";
import { BUNDLED_PLUGIN_FILES, readBundledPlugin, repoRoot } from "./packages.js";
import { PLUGIN_ICONS, type MarketplaceCategory, type PluginIcon, type RegistryPlugin, type RegistryScreenshot } from "./types.js";

const CATEGORIES = new Set<string>(["payment", "overlay", "chat-source", "tool"]);
const ICONS = new Set<string>(PLUGIN_ICONS);

/**
 * Official plugins that ship in this process but are not in the signed index yet.
 * The signature of official.json is unchanged. These rows let the dashboard
 * enable a plugin the maintainer has not re-signed.
 */
export function unsignedBundledPlugins(signedIds: ReadonlySet<string>, root = repoRoot()): RegistryPlugin[] {
  const cards = readListingCards(root);
  const plugins: RegistryPlugin[] = [];
  for (const [id, relative] of Object.entries(BUNDLED_PLUGIN_FILES)) {
    if (signedIds.has(id)) continue;
    let manifest;
    try {
      manifest = parseManifest(JSON.parse(readFileSync(resolve(root, relative), "utf8")) as unknown);
    } catch {
      continue;
    }
    let digest = "";
    try {
      digest = readBundledPlugin(id, root).digest;
    } catch {
      continue;
    }
    const card = cards.get(id);
    plugins.push({
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      api: "0.1",
      category: card?.category ?? inferCategory(manifest.kind),
      author: card?.author ?? "S4N",
      official: true,
      description: manifest.description ?? "",
      icon: card?.icon ?? "wrench",
      permissions: [...manifest.permissions],
      kind: [...manifest.kind],
      changelog: card?.changelog ?? manifest.version,
      compatibility: { core: "0.1", pluginSpec: "0.1" },
      sha256: digest,
      featured: card?.featured ?? false,
      screenshots: card?.screenshots ?? [],
    });
  }
  return plugins;
}

function inferCategory(kind: readonly string[]): MarketplaceCategory {
  if (kind.includes("payment")) return "payment";
  if (kind.includes("overlay")) return "overlay";
  if (kind.includes("connector")) return "chat-source";
  return "tool";
}

interface ListingCard {
  category: MarketplaceCategory;
  author: string;
  featured: boolean;
  icon: PluginIcon;
  changelog: string;
  screenshots: RegistryScreenshot[];
}

function readListingCards(root: string): Map<string, ListingCard> {
  const cards = new Map<string, ListingCard>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(resolve(root, "apps/api/registry/listings.json"), "utf8")) as unknown;
  } catch {
    return cards;
  }
  if (!Array.isArray(parsed)) return cards;
  for (const item of parsed) {
    if (!isRecord(item) || typeof item.id !== "string") continue;
    const category = typeof item.category === "string" && CATEGORIES.has(item.category) ? (item.category as MarketplaceCategory) : "tool";
    const icon = typeof item.icon === "string" && ICONS.has(item.icon) ? (item.icon as PluginIcon) : "wrench";
    const screenshots: RegistryScreenshot[] = [];
    if (Array.isArray(item.screenshots)) {
      for (const shot of item.screenshots) {
        if (!isRecord(shot) || typeof shot.alt !== "string" || typeof shot.caption !== "string") continue;
        const frame = shot.frame === "checkout" || shot.frame === "overlay" || shot.frame === "chat" || shot.frame === "tool" ? shot.frame : "tool";
        screenshots.push({ alt: shot.alt, caption: shot.caption, frame });
      }
    }
    cards.set(item.id, {
      category,
      author: typeof item.author === "string" && item.author.trim() !== "" ? item.author : "S4N",
      featured: item.featured === true,
      icon,
      changelog: typeof item.changelog === "string" ? item.changelog : "",
      screenshots,
    });
  }
  return cards;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
