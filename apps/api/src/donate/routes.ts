import type { Context, Hono, MiddlewareHandler } from "hono";
import type { SessionEnv } from "../auth/session.js";
import { rateLimit } from "../auth/rate-limit.js";
import type { DonationLimits } from "../payments/plan.js";
import {
  DONATE_ASSET_MAX_BYTES,
  type DonateAssetSlot,
  type DonateAssetStore,
  isDonateAssetSlot,
} from "./assets.js";
import {
  defaultDonatePage,
  donatePageMessage,
  effectiveDonationLimits,
  presentDonateEditor,
  presentDonatePage,
  validateDonatePageUpdate,
  withAssetFile,
  type DonatePageRecord,
  type PublicDonatePage,
} from "./page.js";
import type { DonatePageStore } from "./store.js";

export async function readPublicDonatePage(
  pages: DonatePageStore,
  bounds: DonationLimits,
): Promise<{ record: DonatePageRecord; page: PublicDonatePage; limits: DonationLimits } | "unavailable"> {
  try {
    const stored = await pages.readPublic();
    const record = stored ?? defaultDonatePage(bounds);
    const limits = effectiveDonationLimits(record, bounds);
    return { record, page: presentDonatePage(record, bounds), limits };
  } catch {
    return "unavailable";
  }
}

export function registerDonatePageRoutes(
  app: Hono<SessionEnv>,
  deps: {
    pages: DonatePageStore;
    assets?: DonateAssetStore;
    session: MiddlewareHandler<SessionEnv>;
    guard: MiddlewareHandler<SessionEnv>;
    donationMin: number;
    donationMax: number;
    caller: (forwardedFor: string | undefined) => string;
  },
): void {
  const bounds = { min: deps.donationMin, max: deps.donationMax };
  const limited = rateLimit({
    windowMs: 60_000,
    max: 30,
    key: (c) => `donate-page:${deps.caller(c.req.header("x-forwarded-for"))}`,
  });

  app.get("/api/donate/page", deps.session, async (c) => {
    const record = await readOperatorPage(deps.pages, c.get("operatorId"), bounds);
    if (record === "unavailable") return c.json({ error: "donate_page_unavailable" }, 503);
    return c.json(presentDonateEditor(record ?? defaultDonatePage(bounds), bounds));
  });

  app.put("/api/donate/page", deps.session, deps.guard, limited, async (c) => {
    const operatorId = c.get("operatorId");
    const current = await readOperatorPage(deps.pages, operatorId, bounds);
    if (current === "unavailable") return c.json({ error: "donate_page_unavailable" }, 503);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid_json" }, 422);
    }
    const parsed = validateDonatePageUpdate(body, current, bounds);
    if (!parsed.ok) {
      return c.json({ error: "invalid_page", issue: parsed.issue, message: donatePageMessage(parsed.issue, bounds) }, 422);
    }
    try {
      await deps.pages.write(operatorId, parsed.value);
    } catch {
      return c.json({ error: "donate_page_unavailable" }, 503);
    }
    return c.json(presentDonateEditor(parsed.value, bounds));
  });

  app.post("/api/donate/assets/:slot", deps.session, deps.guard, limited, async (c) => {
    const slot = c.req.param("slot");
    if (!isDonateAssetSlot(slot)) return c.json({ error: "unknown_asset" }, 404);
    if (deps.assets === undefined) return c.json({ error: "donate_assets_unavailable" }, 503);
    return saveSlot(c, deps, bounds, slot);
  });

  app.delete("/api/donate/assets/:slot", deps.session, deps.guard, limited, async (c) => {
    const slot = c.req.param("slot");
    if (!isDonateAssetSlot(slot)) return c.json({ error: "unknown_asset" }, 404);
    if (deps.assets === undefined) return c.json({ error: "donate_assets_unavailable" }, 503);
    const operatorId = c.get("operatorId");
    const current = await readOperatorPage(deps.pages, operatorId, bounds);
    if (current === "unavailable") return c.json({ error: "donate_page_unavailable" }, 503);
    const previous = fileOf(current, slot);
    const next = withAssetFile(current, bounds, slot, null);
    try {
      await deps.pages.write(operatorId, next);
    } catch {
      return c.json({ error: "donate_page_unavailable" }, 503);
    }
    if (previous !== null) await deps.assets.remove(previous);
    return c.json(presentDonateEditor(next, bounds));
  });

  app.get("/api/donate/assets/:name", async (c) => {
    if (deps.assets === undefined) return c.json({ error: "donate_assets_unavailable" }, 503);
    const stored = await deps.assets.read(c.req.param("name"));
    if (stored === null) return c.json({ error: "not_found" }, 404);
    return new Response(stored.bytes, {
      status: 200,
      headers: {
        "content-type": stored.contentType,
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  });
}

async function saveSlot(
  c: Context<SessionEnv>,
  deps: { pages: DonatePageStore; assets?: DonateAssetStore },
  bounds: DonationLimits,
  slot: DonateAssetSlot,
): Promise<Response> {
  const assets = deps.assets;
  if (assets === undefined) return c.json({ error: "donate_assets_unavailable" }, 503);
  const limit = DONATE_ASSET_MAX_BYTES[slot];
  const length = Number(c.req.header("content-length") ?? "0");
  if (Number.isFinite(length) && length > limit + 16_384) {
    return c.json({ error: "too_large", message: sizeMessage(slot) }, 422);
  }
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) return c.json({ error: "invalid_image", message: typeMessage() }, 422);
  if (file.size > limit) return c.json({ error: "too_large", message: sizeMessage(slot) }, 422);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const saved = await assets.save(bytes, file.type || "", limit);
  if ("error" in saved) {
    const tooLarge = saved.error === "too_large";
    return c.json(
      { error: tooLarge ? "too_large" : "invalid_image", message: tooLarge ? sizeMessage(slot) : typeMessage() },
      422,
    );
  }
  const operatorId = c.get("operatorId");
  const current = await readOperatorPage(deps.pages, operatorId, bounds);
  if (current === "unavailable") {
    await assets.remove(saved.name);
    return c.json({ error: "donate_page_unavailable" }, 503);
  }
  const next = withAssetFile(current, bounds, slot, saved.name);
  try {
    await deps.pages.write(operatorId, next);
  } catch {
    await assets.remove(saved.name);
    return c.json({ error: "donate_page_unavailable" }, 503);
  }
  const previous = fileOf(current, slot);
  if (previous !== null && previous !== saved.name) await assets.remove(previous);
  return c.json(presentDonateEditor(next, bounds));
}

async function readOperatorPage(
  pages: DonatePageStore,
  operatorId: string,
  bounds: DonationLimits,
): Promise<DonatePageRecord | null | "unavailable"> {
  try {
    return await pages.read(operatorId);
  } catch {
    return "unavailable";
  }
}

function fileOf(record: DonatePageRecord | null, slot: DonateAssetSlot): string | null {
  if (record === null) return null;
  if (slot === "banner") return record.bannerFile;
  if (slot === "avatar") return record.avatarFile;
  return record.backgroundFile;
}

function sizeMessage(slot: DonateAssetSlot): string {
  if (slot === "avatar") return "頭像最大 2 MB，而且只能是 PNG、JPEG 或 WebP。";
  return "這張圖片最大 5 MB，而且只能是 PNG、JPEG 或 WebP。";
}

function typeMessage(): string {
  return "只接受 PNG、JPEG 或 WebP。伺服器會核對檔頭，不接受 SVG 與 GIF。";
}
