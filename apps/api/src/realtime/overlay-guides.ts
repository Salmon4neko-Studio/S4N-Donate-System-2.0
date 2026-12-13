/** How long an OBS position guide stays on before the server turns it off. */
export const OVERLAY_GUIDE_TTL_MS = 10 * 60 * 1000;

export interface OverlayGuideView {
  showPositions: boolean;
  /** ISO time when the guide turns itself off. Null while it is off. */
  expiresAt: string | null;
  remainingMs: number;
}

export interface OverlayGuideSlot {
  pluginId: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Timer {
  cancel: () => void;
}

interface Row {
  expiresAt: number;
  timer: Timer;
}

export interface OverlayGuideHub {
  read(operatorId: string): OverlayGuideView;
  /** Turn the guide on for `ttlMs`, or off. Turning it on starts the window over. */
  set(operatorId: string, showPositions: boolean): OverlayGuideView;
  /** Tell connected overlay clients to send a fresh snapshot. No-op while the guide is off. */
  touch(operatorId: string): void;
  /** Re-read slots after a plugin is enabled or removed. */
  touchAll(): void;
  subscribe(operatorId: string, listener: () => void): () => void;
}

const OFF: OverlayGuideView = { showPositions: false, expiresAt: null, remainingMs: 0 };

/**
 * Process-local guide flag for each operator. A restart clears it, which is the
 * safe direction: outlines disappear until someone turns them on again.
 */
export function createOverlayGuideHub(options?: {
  ttlMs?: number;
  now?: () => number;
  schedule?: (callback: () => void, delayMs: number) => Timer;
}): OverlayGuideHub {
  const ttlMs = options?.ttlMs ?? OVERLAY_GUIDE_TTL_MS;
  const now = options?.now ?? Date.now;
  const schedule = options?.schedule ?? defaultSchedule;
  const rows = new Map<string, Row>();
  const listeners = new Map<string, Set<() => void>>();

  function notify(operatorId: string): void {
    const set = listeners.get(operatorId);
    if (set === undefined) return;
    for (const listener of [...set]) {
      try {
        listener();
      } catch {
        // One client must not stop the others.
      }
    }
  }

  function clear(operatorId: string): void {
    const row = rows.get(operatorId);
    if (row === undefined) return;
    row.timer.cancel();
    rows.delete(operatorId);
  }

  function expire(operatorId: string): void {
    if (!rows.has(operatorId)) return;
    clear(operatorId);
    notify(operatorId);
  }

  function present(operatorId: string): OverlayGuideView {
    const row = rows.get(operatorId);
    if (row === undefined) return OFF;
    const clock = now();
    if (clock >= row.expiresAt) {
      expire(operatorId);
      return OFF;
    }
    return {
      showPositions: true,
      expiresAt: new Date(row.expiresAt).toISOString(),
      remainingMs: row.expiresAt - clock,
    };
  }

  return {
    read: present,
    set(operatorId, showPositions) {
      clear(operatorId);
      if (showPositions) {
        const expiresAt = now() + ttlMs;
        rows.set(operatorId, {
          expiresAt,
          timer: schedule(() => expire(operatorId), Math.max(0, expiresAt - now())),
        });
      }
      notify(operatorId);
      return present(operatorId);
    },
    touch(operatorId) {
      if (present(operatorId).showPositions) notify(operatorId);
    },
    touchAll() {
      for (const operatorId of [...rows.keys()]) {
        if (present(operatorId).showPositions) notify(operatorId);
      }
    },
    subscribe(operatorId, listener) {
      let set = listeners.get(operatorId);
      if (set === undefined) {
        set = new Set();
        listeners.set(operatorId, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) listeners.delete(operatorId);
      };
    },
  };
}

function defaultSchedule(callback: () => void, delayMs: number): Timer {
  const timer = setTimeout(callback, delayMs);
  timer.unref?.();
  return { cancel: () => clearTimeout(timer) };
}
