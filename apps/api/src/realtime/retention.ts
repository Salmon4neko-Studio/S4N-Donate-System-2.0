import type { EventStore } from "./event-store.js";

/**
 * Chat rows written by older versions. New `s4n.chat.*` events are not appended.
 * Donations, goals, and the rest use the longer default.
 */
export const CHAT_EVENT_TYPES = ["s4n.chat.message", "s4n.chat.delete", "s4n.chat.clear"] as const;

const chatEventTypes: ReadonlySet<string> = new Set(CHAT_EVENT_TYPES);

export function isChatEventType(type: string): boolean {
  return chatEventTypes.has(type);
}

/** Marketplace audit stays after donation and chat retention. */
export const AUDIT_EVENT_TYPES = ["s4n.plugin.changed"] as const;

export interface RetentionPolicy {
  chatMs: number;
  defaultMs: number;
}

export async function purgeExpired(
  store: EventStore,
  policy: RetentionPolicy,
  now = new Date(),
): Promise<{ chat: number; other: number }> {
  const chat = await store.purge({
    olderThan: new Date(now.getTime() - policy.chatMs),
    types: CHAT_EVENT_TYPES,
  });
  const other = await store.purge({
    olderThan: new Date(now.getTime() - policy.defaultMs),
    excludeTypes: [...CHAT_EVENT_TYPES, ...AUDIT_EVENT_TYPES],
  });
  return { chat, other };
}

/** Runs once, then on the interval. The timer does not keep the process alive. */
export function startEventRetention(store: EventStore, policy: RetentionPolicy, intervalMs: number): () => void {
  const run = () => {
    void purgeExpired(store, policy).catch(() => undefined);
  };
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  run();
  return () => clearInterval(timer);
}
