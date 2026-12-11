import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryLedger } from "../payments/memory-ledger.js";
import { createTestApp, setupOperator, TEST_ORIGIN } from "../test/fixture.js";
import { amountBelowMinimumMessage } from "./page.js";

test("creating a donation enforces the page minimum and the provider floor", async () => {
  let created = 0;
  const ledger = createMemoryLedger();
  const original = ledger.create.bind(ledger);
  ledger.create = async (order) => {
    created += 1;
    return original(order);
  };
  const { app } = createTestApp({ ledger });
  const cookie = await setupOperator(app);
  const headers = { origin: TEST_ORIGIN, cookie, "content-type": "application/json" };

  const belowFloor = await donate(app, 10);
  assert.equal(belowFloor.status, 422);
  const floorBody = (await belowFloor.json()) as { error?: string; message?: string };
  assert.equal(floorBody.error, "amount_below_minimum");
  assert.equal(floorBody.message, "金額不可低於最低贊助金額 30 元。");
  assert.equal(created, 0);

  const lowered = await app.request("/api/donate/page", {
    method: "PUT",
    headers,
    body: JSON.stringify(pageBody({ minAmount: 10 })),
  });
  assert.equal(lowered.status, 422);
  const loweredBody = (await lowered.json()) as { issue?: string; message?: string };
  assert.equal(loweredBody.issue, "min_below_provider");
  assert.match(loweredBody.message ?? "", /不可低於金流下限 30/);

  const raised = await app.request("/api/donate/page", {
    method: "PUT",
    headers,
    body: JSON.stringify(pageBody({ minAmount: 100, presetAmounts: [100, 300, 500] })),
  });
  assert.equal(raised.status, 200);

  const belowPage = await donate(app, 40);
  assert.equal(belowPage.status, 422);
  const pageBodyJson = (await belowPage.json()) as { error?: string; message?: string; minAmount?: number };
  assert.equal(pageBodyJson.error, "amount_below_minimum");
  assert.equal(pageBodyJson.message, "金額不可低於最低贊助金額 100 元。");
  assert.equal(pageBodyJson.minAmount, 100);
  assert.equal(created, 0);

  const accepted = await donate(app, 100);
  const acceptedBody = (await accepted.json()) as { error?: string };
  assert.notEqual(acceptedBody.error, "amount_below_minimum");
  assert.equal(amountBelowMinimumMessage({ amountMinor: 100 }, { min: 100, max: 20_000 }), null);
  assert.equal(amountBelowMinimumMessage({ amountMinor: 99 }, { min: 100, max: 20_000 }), "金額不可低於最低贊助金額 100 元。");
});

function donate(
  app: { request: (input: string, init?: RequestInit) => Response | Promise<Response> },
  amountMinor: number,
): Promise<Response> {
  return Promise.resolve(
    app.request("/api/donations", {
      method: "POST",
      headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        pluginId: "official.ecpay",
        amountMinor,
        currency: "TWD",
        donorName: "小光",
        message: "謝謝",
      }),
    }),
  );
}

function pageBody(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    title: "送給這位創作者",
    bio: "嗨",
    accentColor: "#F28500",
    backgroundKind: "theme",
    backgroundColor: "",
    socialLinks: [],
    presetAmounts: [50, 100, 300, 500, 1000],
    minAmount: 30,
    ...overrides,
  };
}
