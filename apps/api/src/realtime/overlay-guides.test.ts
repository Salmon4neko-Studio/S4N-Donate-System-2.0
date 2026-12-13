import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { serve } from "@hono/node-server";
import { WebSocket, WebSocketServer } from "ws";
import { createOfficialCatalog } from "../plugins/catalog.js";
import { createTestApp, setupOperator, TEST_ORIGIN } from "../test/fixture.js";
import { createMemoryOverlayLayoutStore } from "./overlay-layout.js";
import { canvasPlugins, viewLayout } from "./overlay-layout.js";
import { createOverlayGuideHub, OVERLAY_GUIDE_TTL_MS } from "./overlay-guides.js";
import { mountOverlaySocket } from "./overlay-socket.js";

test("overlay position guides are per operator and turn off after ten minutes", () => {
  let now = 1_700_000_000_000;
  const pending: { at: number; fn: () => void; cancelled: boolean }[] = [];
  const guides = createOverlayGuideHub({
    now: () => now,
    schedule: (fn, delayMs) => {
      const entry = { at: now + delayMs, fn, cancelled: false };
      pending.push(entry);
      return { cancel: () => { entry.cancelled = true; } };
    },
  });
  let heard = 0;
  guides.subscribe("operator-a", () => {
    heard += 1;
  });

  const on = guides.set("operator-a", true);
  assert.equal(on.showPositions, true);
  assert.equal(on.remainingMs, OVERLAY_GUIDE_TTL_MS);
  assert.equal(on.expiresAt, new Date(now + OVERLAY_GUIDE_TTL_MS).toISOString());
  assert.equal(guides.read("operator-b").showPositions, false);
  assert.equal(heard, 1);

  guides.touch("operator-a");
  guides.touch("operator-b");
  guides.touchAll();
  assert.equal(heard, 3);

  now += OVERLAY_GUIDE_TTL_MS;
  for (const entry of pending) {
    if (!entry.cancelled && entry.at <= now) {
      entry.cancelled = true;
      entry.fn();
    }
  }
  assert.equal(guides.read("operator-a").showPositions, false);
  assert.equal(guides.read("operator-a").remainingMs, 0);
  assert.equal(heard, 4);

  guides.set("operator-a", true);
  now += OVERLAY_GUIDE_TTL_MS;
  assert.equal(guides.read("operator-a").showPositions, false);
});

test("turning overlay guides on requires a session and the dashboard origin", async () => {
  const { app } = createTestApp();
  const anonymous = await app.request("/api/overlay/guides", {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ showPositions: true }),
  });
  assert.equal(anonymous.status, 401);

  const cookie = await setupOperator(app);
  const crossSite = await app.request("/api/overlay/guides", {
    method: "PUT",
    headers: { origin: "https://evil.example", cookie, "content-type": "application/json" },
    body: JSON.stringify({ showPositions: true }),
  });
  assert.equal(crossSite.status, 403);

  const invalid = await app.request("/api/overlay/guides", {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, cookie, "content-type": "application/json" },
    body: JSON.stringify({ showPositions: "yes" }),
  });
  assert.equal(invalid.status, 422);

  const off = await app.request("/api/overlay/guides", { headers: { cookie } });
  assert.equal(off.status, 200);
  assert.equal(((await off.json()) as { showPositions: boolean }).showPositions, false);

  const on = await app.request("/api/overlay/guides", {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, cookie, "content-type": "application/json" },
    body: JSON.stringify({ showPositions: true }),
  });
  assert.equal(on.status, 200);
  const body = (await on.json()) as { showPositions: boolean; remainingMs: number; expiresAt: string | null };
  assert.equal(body.showPositions, true);
  assert.ok(body.remainingMs <= OVERLAY_GUIDE_TTL_MS && body.remainingMs > OVERLAY_GUIDE_TTL_MS - 5_000);
  assert.equal(typeof body.expiresAt, "string");
});

test("overlay guides broadcast to connected clients and to clients that connect later", { timeout: 30_000 }, async () => {
  let now = 1_700_000_000_000;
  const pending: { at: number; fn: () => void; cancelled: boolean }[] = [];
  const guides = createOverlayGuideHub({
    now: () => now,
    schedule: (fn, delayMs) => {
      const entry = { at: now + delayMs, fn, cancelled: false };
      pending.push(entry);
      return { cancel: () => { entry.cancelled = true; } };
    },
  });
  const layouts = createMemoryOverlayLayoutStore();
  const fixture = createTestApp({ guides, layouts });
  const sockets = new WebSocketServer({ noServer: true });
  mountOverlaySocket(fixture.app, {
    bus: fixture.bus,
    catalog: createOfficialCatalog(),
    tokenValid: (token) => fixture.auth.overlayTokenValid(token),
    pluginEnabled: async (pluginId) => (await fixture.installations.enabledIds()).has(pluginId),
    readPublicSettings: (pluginId) => fixture.secrets.readPublicSettings(pluginId),
    positionGuides: {
      guides,
      operatorForToken: (token) => fixture.auth.overlayOperatorId(token),
      readGuideSlots: async (operatorId) => {
        if (!guides.read(operatorId).showPositions) return [];
        const [stored, enabled] = await Promise.all([layouts.read(operatorId), fixture.installations.enabledIds()]);
        return viewLayout(stored, canvasPlugins(createOfficialCatalog()), enabled).slots;
      },
    },
  });
  const server = await listen(fixture.app.fetch, sockets);
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const port = address.port;
  try {
    const cookie = await setupOperator(fixture.app);
    await fixture.installations.setEnabled("official.alerts", true, "0.3.0");
    await fixture.installations.setEnabled("official.goals", true, "0.1.0");
    const headers = { origin: TEST_ORIGIN, cookie, "content-type": "application/json" };
    const issued = await fixture.app.request("/api/overlay/token", { method: "POST", headers });
    assert.equal(issued.status, 200);
    const token = new URL(((await issued.json()) as { url: string }).url).searchParams.get("token");
    assert.ok(token);

    const denied = await closeCode(`ws://127.0.0.1:${port}/ws/overlay?guides=1`);
    assert.equal(denied, 4001);

    const plugin = await connectedSocket(
      `ws://127.0.0.1:${port}/ws/overlay?token=${encodeURIComponent(token)}&plugin=official.alerts`,
    );
    await waitForMessage(plugin, (raw) => raw.includes("overlay socket ready"));
    const stage = await connectedSocket(
      `ws://127.0.0.1:${port}/ws/overlay?token=${encodeURIComponent(token)}&guides=1`,
    );
    const initial = JSON.parse(await waitForMessage(stage, (raw) => raw.includes("overlay guides"))) as {
      showPositions?: boolean;
    };
    assert.equal(initial.showPositions, false);

    const enabled = await fixture.app.request("/api/overlay/guides", {
      method: "PUT",
      headers,
      body: JSON.stringify({ showPositions: true }),
    });
    assert.equal(enabled.status, 200);
    const shown = JSON.parse(
      await waitForMessage(stage, (raw) => raw.includes("overlay guides") && raw.includes('"showPositions":true')),
    ) as { slots?: Array<{ pluginId: string; name: string; x: number }> };
    assert.equal(shown.slots?.find((slot) => slot.pluginId === "official.alerts")?.name, "贊助提醒");
    const pluginShown = JSON.parse(
      await waitForMessage(plugin, (raw) => raw.includes("overlay guides") && raw.includes('"showPositions":true')),
    ) as { showPositions?: boolean };
    assert.equal(pluginShown.showPositions, true);

    const saved = await fixture.app.request("/api/overlay/layout", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        width: 1920,
        height: 1080,
        slots: {
          "official.alerts": { x: 0.2, y: 0.3, width: 0.4, height: 0.25 },
          "official.goals": { x: 0.05, y: 0.05, width: 0.4, height: 0.16 },
        },
      }),
    });
    assert.equal(saved.status, 200);
    const moved = JSON.parse(
      await waitForMessage(
        stage,
        (raw) => raw.includes("overlay guides") && raw.includes('"x":0.2') && raw.includes("贊助提醒"),
      ),
    ) as { slots?: Array<{ pluginId: string; name: string; x: number }> };
    assert.equal(moved.slots?.find((slot) => slot.pluginId === "official.alerts")?.x, 0.2);
    assert.equal(moved.slots?.find((slot) => slot.pluginId === "official.goals")?.name, "目標進度");

    const late = await connectedSocket(
      `ws://127.0.0.1:${port}/ws/overlay?token=${encodeURIComponent(token)}&guides=1`,
    );
    const replayed = JSON.parse(await waitForMessage(late, (raw) => raw.includes("overlay guides"))) as {
      showPositions?: boolean;
      slots?: Array<{ pluginId: string; x: number }>;
    };
    assert.equal(replayed.showPositions, true);
    assert.equal(replayed.slots?.find((slot) => slot.pluginId === "official.alerts")?.x, 0.2);

    const stageBeforeOff = stage.messages.length;
    const pluginBeforeOff = plugin.messages.length;
    now += OVERLAY_GUIDE_TTL_MS;
    for (const entry of pending) {
      if (!entry.cancelled && entry.at <= now) {
        entry.cancelled = true;
        entry.fn();
      }
    }
    const hidden = JSON.parse(
      await waitForMessage(
        stage,
        (raw) => raw.includes("overlay guides") && raw.includes('"showPositions":false'),
        stageBeforeOff,
      ),
    ) as { showPositions?: boolean; slots?: unknown[] };
    assert.equal(hidden.showPositions, false);
    assert.deepEqual(hidden.slots, []);
    const pluginHidden = JSON.parse(
      await waitForMessage(
        plugin,
        (raw) => raw.includes("overlay guides") && raw.includes('"showPositions":false'),
        pluginBeforeOff,
      ),
    ) as { showPositions?: boolean };
    assert.equal(pluginHidden.showPositions, false);

    plugin.ws.close();
    stage.ws.close();
    late.ws.close();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    sockets.close();
  }
});

function listen(fetch: (request: Request) => Response | Promise<Response>, sockets: WebSocketServer): Promise<Server> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("listen timeout")), 5000);
    let server!: Server;
    server = serve(
      {
        fetch: fetch as Parameters<typeof serve>[0]["fetch"],
        port: 0,
        hostname: "127.0.0.1",
        websocket: { server: sockets },
      },
      (_info: AddressInfo) => {
        clearTimeout(timer);
        resolve(server);
      },
    ) as Server;
    server.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

interface LiveSocket {
  ws: WebSocket;
  messages: string[];
}

function connectedSocket(url: string): Promise<LiveSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: string[] = [];
    ws.on("message", (data) => {
      messages.push(String(data));
    });
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error("open timeout"));
    }, 3000);
    ws.once("open", () => {
      clearTimeout(timer);
      resolve({ ws, messages });
    });
    ws.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function waitForMessage(socket: LiveSocket, match: (raw: string) => boolean, from = 0): Promise<string> {
  const started = Date.now();
  while (Date.now() - started < 3000) {
    const found = socket.messages.slice(from).find(match);
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`message timeout: ${socket.messages.slice(from).join("\n")}`);
}

function closeCode(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error("timeout"));
    }, 3000);
    ws.once("close", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    ws.once("error", () => {
      // The close event carries the code.
    });
  });
}
