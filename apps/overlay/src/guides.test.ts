import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeGuideMessage, readGuideFrame, subscribeGuides } from "./guides.ts";

test("guide messages update the shared frame and other system messages are left alone", () => {
  let seen = 0;
  const stop = subscribeGuides(() => {
    seen += 1;
  });
  assert.equal(seen, 1);
  assert.equal(consumeGuideMessage("not json"), false);
  assert.equal(consumeGuideMessage(JSON.stringify({ channel: "system", message: "overlay socket ready", settings: {} })), false);
  assert.equal(
    consumeGuideMessage(
      JSON.stringify({
        channel: "system",
        message: "overlay guides",
        showPositions: true,
        expiresAt: "2026-12-13T00:10:00.000Z",
        slots: [{ pluginId: "official.alerts", name: "贊助提醒", x: 0.2, y: 0.3, width: 0.4, height: 0.25 }],
      }),
    ),
    true,
  );
  assert.equal(seen, 2);
  let frame = hidden();
  const stopNext = subscribeGuides((next) => {
    frame = next;
  });
  assert.equal(frame.showPositions, true);
  assert.equal(frame.slots[0]?.name, "贊助提醒");
  assert.equal(
    consumeGuideMessage(
      JSON.stringify({
        channel: "system",
        message: "overlay guides",
        showPositions: true,
        expiresAt: null,
        slots: [{ pluginId: "official.alerts", name: "贊助提醒", x: 1.2, y: 0, width: 0.2, height: 0.2 }],
      }),
    ),
    true,
  );
  assert.equal(frame.showPositions, true);
  assert.equal(readGuideFrame({ showPositions: false, expiresAt: null, slots: [] })?.showPositions, false);
  stop();
  stopNext();
});

function hidden(): { showPositions: boolean; slots: Array<{ name?: string }> } {
  return { showPositions: false, slots: [] };
}
