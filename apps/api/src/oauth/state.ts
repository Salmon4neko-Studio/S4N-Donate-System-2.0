import { randomBytes } from "node:crypto";

export type OAuthProviderName = "youtube" | "twitch";

const TTL_MS = 10 * 60 * 1000;

interface PendingState {
  sessionId: string;
  provider: OAuthProviderName;
  verifier: string;
  expiresAt: number;
}

export interface OAuthStateStore {
  issue(input: { sessionId: string; provider: OAuthProviderName; verifier: string; now: number }): string;
  /** Single use. A mismatch, expiry, or replay returns null and still burns the state. */
  consume(input: { state: string; sessionId: string; provider: OAuthProviderName; now: number }): string | null;
}

export function createOAuthStateStore(): OAuthStateStore {
  const rows = new Map<string, PendingState>();
  return {
    issue({ sessionId, provider, verifier, now }) {
      const state = randomBytes(32).toString("base64url");
      rows.set(state, { sessionId, provider, verifier, expiresAt: now + TTL_MS });
      return state;
    },
    consume({ state, sessionId, provider, now }) {
      const row = rows.get(state);
      if (row !== undefined) rows.delete(state);
      if (row === undefined) return null;
      if (row.sessionId !== sessionId || row.provider !== provider) return null;
      if (now > row.expiresAt) return null;
      return row.verifier;
    },
  };
}
