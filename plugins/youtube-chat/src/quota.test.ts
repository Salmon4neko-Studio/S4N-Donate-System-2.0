import assert from "node:assert/strict";
import { test } from "node:test";
import { listLiveChatMessages } from "./broadcast.js";
import { backoffMs } from "./quota.js";

test("quotaExceeded and rateLimitExceeded back off instead of polling again immediately", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls += 1;
    const reason = calls === 1 ? "quotaExceeded" : "rateLimitExceeded";
    return new Response(
      JSON.stringify({ error: { code: 403, errors: [{ reason, domain: "youtube.quota" }] } }),
      { status: 403, headers: { "content-type": "application/json" } },
    );
  };
  const quota = await listLiveChatMessages(fetchImpl, "access-token", "chat", null, "ucchannel");
  assert.deepEqual(quota, { kind: "quota", reason: "quotaExceeded" });
  const rate = await listLiveChatMessages(fetchImpl, "access-token", "chat", "next", "ucchannel");
  assert.deepEqual(rate, { kind: "quota", reason: "rateLimitExceeded" });
  assert.equal(calls, 2);

  assert.equal(backoffMs("quotaExceeded", 0), 5 * 60_000);
  assert.ok(backoffMs("quotaExceeded", 1) > backoffMs("quotaExceeded", 0));
  assert.ok(backoffMs("rateLimitExceeded", 0) < backoffMs("quotaExceeded", 0));
  assert.equal(backoffMs("quotaExceeded", 20), 6 * 60 * 60_000);
  assert.equal(backoffMs("rateLimitExceeded", 20), 5 * 60_000);
  assert.ok(backoffMs("quotaExceeded", 6) < 6 * 60 * 60_000);
});

test("a successful page reports the wait YouTube asked for and the next token", async () => {
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    assert.equal(url.includes("pageToken=abc"), true);
    assert.equal(url.includes("access"), false);
    return new Response(
      JSON.stringify({
        nextPageToken: "def",
        pollingIntervalMillis: 7_500,
        items: [
          {
            id: "LCC.1",
            snippet: {
              type: "textMessageEvent",
              publishedAt: "2026-06-01T00:00:00.000Z",
              textMessageDetails: { messageText: "嗨" },
            },
            authorDetails: { channelId: "UCfan00000000000000000009", displayName: "觀眾" },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const page = await listLiveChatMessages(fetchImpl, "access-token", "chat", "abc", "ucchannel");
  assert.equal(page.kind, "page");
  if (page.kind !== "page") return;
  assert.equal(page.page.nextPageToken, "def");
  assert.equal(page.page.pollingIntervalMillis, 7_500);
  assert.equal(page.page.actions[0]?.type, "message");
});
