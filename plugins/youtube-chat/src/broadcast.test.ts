import assert from "node:assert/strict";
import { test } from "node:test";
import { detectLiveChat, readBroadcastList, readVideo } from "./broadcast.js";
import { parseVideoId } from "./ids.js";

test("an active broadcast exposes its live chat id", () => {
  const found = readBroadcastList({
    items: [
      {
        id: "broadcast",
        snippet: { liveChatId: "chat-live", channelId: "UCAbcd_efghijklmnopqr12" },
        status: { lifeCycleStatus: "live" },
      },
    ],
  });
  assert.deepEqual(found, { kind: "live", liveChatId: "chat-live", channelKey: "ucabcd_efghijklmnopqr12" });
  assert.deepEqual(readBroadcastList({ items: [] }), { kind: "offline" });
});

test("a video id or URL uses activeLiveChatId, and a finished video is offline", () => {
  assert.equal(parseVideoId("dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseVideoId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseVideoId("https://www.youtube.com/live/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseVideoId("not a video"), null);

  assert.deepEqual(
    readVideo({
      items: [
        {
          snippet: { channelId: "UCyyyyyyyyyyyyyyyyyyyy" },
          liveStreamingDetails: { activeLiveChatId: "from-video" },
        },
      ],
    }),
    { kind: "live", liveChatId: "from-video", channelKey: "ucyyyyyyyyyyyyyyyyyyyy" },
  );
  assert.deepEqual(readVideo({ items: [{ liveStreamingDetails: {} }] }), { kind: "offline" });
});

test("detectLiveChat calls broadcasts when no video is set, and videos when one is", async () => {
  const seen: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    seen.push(url);
    if (url.includes("liveBroadcasts")) {
      return json({
        items: [{ snippet: { liveChatId: "auto-chat", channelId: "UCautoautoautoautoautoaa" } }],
      });
    }
    return json({
      items: [
        {
          snippet: { channelId: "UCmanualmanualmanualmanu" },
          liveStreamingDetails: { activeLiveChatId: "manual-chat" },
        },
      ],
    });
  };
  const auto = await detectLiveChat(fetchImpl, "token-not-logged", "");
  assert.equal(auto.kind, "live");
  if (auto.kind === "live") assert.equal(auto.liveChatId, "auto-chat");
  assert.equal(seen[0]?.includes("broadcastStatus=active"), true);
  assert.equal(seen[0]?.includes("token-not-logged"), false);

  const manual = await detectLiveChat(fetchImpl, "token-not-logged", "https://youtu.be/dQw4w9WgXcQ");
  assert.equal(manual.kind, "live");
  if (manual.kind === "live") assert.equal(manual.liveChatId, "manual-chat");
  assert.equal(seen[1]?.includes("/videos?"), true);
  assert.equal(seen[1]?.includes("id=dQw4w9WgXcQ"), true);
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
