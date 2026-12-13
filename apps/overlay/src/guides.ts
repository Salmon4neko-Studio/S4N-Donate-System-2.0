export interface GuideSlot {
  pluginId: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GuideFrame {
  showPositions: boolean;
  expiresAt: string | null;
  slots: GuideSlot[];
}

const hidden: GuideFrame = { showPositions: false, expiresAt: null, slots: [] };
let current: GuideFrame = hidden;
const listeners = new Set<(frame: GuideFrame) => void>();

export function subscribeGuides(listener: (frame: GuideFrame) => void): () => void {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

export function consumeGuideMessage(raw: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return false;
  }
  if (!isRecord(parsed) || parsed.channel !== "system" || parsed.message !== "overlay guides") return false;
  const frame = readGuideFrame(parsed);
  if (frame !== null) publish(frame);
  return true;
}

function publish(frame: GuideFrame): void {
  current = frame;
  for (const listener of listeners) listener(frame);
}

export function readGuideFrame(value: Record<string, unknown>): GuideFrame | null {
  if (typeof value.showPositions !== "boolean") return null;
  if (value.expiresAt !== null && typeof value.expiresAt !== "string") return null;
  if (!Array.isArray(value.slots)) return null;
  const slots: GuideSlot[] = [];
  for (const item of value.slots) {
    if (!isRecord(item)) return null;
    if (typeof item.pluginId !== "string" || item.pluginId === "" || typeof item.name !== "string") return null;
    if (!isFraction(item.x) || !isFraction(item.y) || !isFraction(item.width) || !isFraction(item.height)) return null;
    slots.push({
      pluginId: item.pluginId,
      name: item.name,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
    });
  }
  return {
    showPositions: value.showPositions,
    expiresAt: value.expiresAt,
    slots,
  };
}

function isFraction(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
