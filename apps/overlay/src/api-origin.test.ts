import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { overlayHttpUrl, overlaySocketUrl } from "./api-origin.ts";

const OVERLAY = "https://overlay.donate.example";

test("alert sound stays on the overlay origin", () => {
  const url = new URL(overlayHttpUrl(OVERLAY, "/api/overlay/alerts/sound", { token: "abc+def/ghi" }));
  assert.equal(url.origin, OVERLAY);
  assert.equal(url.pathname, "/api/overlay/alerts/sound");
  assert.equal(url.searchParams.get("token"), "abc+def/ghi");
  assert.equal(url.searchParams.get("plugin"), null);
  assert.equal(url.protocol, "https:");
  assert.equal(url.toString().includes("localhost"), false);
});

test("goal and ticker sockets upgrade the overlay origin and keep the plugin filter", () => {
  const goal = new URL(
    overlaySocketUrl(OVERLAY, { token: "goal-token", plugin: "official.goals", since: "12" }),
  );
  assert.equal(goal.protocol, "wss:");
  assert.equal(goal.host, "overlay.donate.example");
  assert.equal(goal.pathname, "/ws/overlay");
  assert.equal(goal.searchParams.get("token"), "goal-token");
  assert.equal(goal.searchParams.get("plugin"), "official.goals");
  assert.equal(goal.searchParams.get("since"), "12");

  const ticker = new URL(overlaySocketUrl("http://localhost:5181", { token: "tick", plugin: "official.ticker" }));
  assert.equal(ticker.protocol, "ws:");
  assert.equal(ticker.host, "localhost:5181");
  assert.equal(ticker.pathname, "/ws/overlay");
  assert.equal(ticker.searchParams.get("plugin"), "official.ticker");
});

test("a path on the origin does not replace the overlay endpoint", () => {
  const url = new URL(overlayHttpUrl(`${OVERLAY}/old`, "/api/overlay/scene", { token: "scene" }));
  assert.equal(url.origin, OVERLAY);
  assert.equal(url.pathname, "/api/overlay/scene");
});

test("overlay sources do not bake a localhost API port", () => {
  const root = join(import.meta.dirname, "..");
  const baked = `http://localhost:${8787}`;
  const hits: string[] = [];
  for (const file of walk(root)) {
    if (readFileSync(file, "utf8").includes(baked)) hits.push(file);
  }
  assert.deepEqual(hits, []);
});

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(path));
    else found.push(path);
  }
  return found;
}
