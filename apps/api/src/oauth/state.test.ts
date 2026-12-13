import assert from "node:assert/strict";
import { test } from "node:test";
import { createOAuthStateStore } from "./state.js";

test("oauth state is bound to the session, single use, and short lived", () => {
  const store = createOAuthStateStore();
  const now = 1_000_000;
  const state = store.issue({ sessionId: "session-a", provider: "youtube", verifier: "verifier-a", now });
  assert.equal(store.consume({ state, sessionId: "session-b", provider: "youtube", now: now + 1 }), null);
  assert.equal(store.consume({ state, sessionId: "session-a", provider: "youtube", now: now + 1 }), null);

  const twitch = store.issue({ sessionId: "session-a", provider: "twitch", verifier: "verifier-t", now });
  assert.equal(store.consume({ state: twitch, sessionId: "session-a", provider: "youtube", now: now + 1 }), null);

  const fresh = store.issue({ sessionId: "session-a", provider: "youtube", verifier: "verifier-b", now });
  assert.equal(store.consume({ state: fresh, sessionId: "session-a", provider: "youtube", now: now + 10 * 60 * 1000 + 1 }), null);

  const ok = store.issue({ sessionId: "session-a", provider: "youtube", verifier: "verifier-c", now });
  assert.equal(store.consume({ state: ok, sessionId: "session-a", provider: "youtube", now: now + 1000 }), "verifier-c");
  assert.equal(store.consume({ state: ok, sessionId: "session-a", provider: "youtube", now: now + 1000 }), null);
});
