import assert from "node:assert/strict";
import { test } from "node:test";
import type { Hono } from "hono";
import { asUntrustedText, type AnyS4nEvent } from "s4n-donate-system-2.0-events";
import { signStripeWebhook } from "s4n-donate-system-2.0-plugin-stripe-checkout";
import type { SessionEnv } from "../auth/session.js";
import { createTestApp, setupOperator, TEST_ORIGIN } from "../test/fixture.js";
import type { LedgerOrder } from "./ledger.js";
import { createMemoryLedger } from "./memory-ledger.js";

const SECRET_KEY = "sk_test_example";
const WEBHOOK_SECRET = "whsec_example";

let stripeFetchChain: Promise<void> = Promise.resolve();

/** Checkout tests replace global fetch. Keep those replacements from overlapping. */
function withStripeFetch(run: () => Promise<void>): Promise<void> {
  const job = stripeFetchChain.then(run, run);
  stripeFetchChain = job.then(
    () => undefined,
    () => undefined,
  );
  return job;
}

function order(id: string, amount = 100): LedgerOrder {
  return {
    id,
    providerId: "official.stripe-checkout",
    amountMinor: amount,
    currency: "TWD",
    status: "created",
    providerRef: null,
    donorName: asUntrustedText("小光"),
    message: asUntrustedText("謝謝"),
    expiresAt: null,
    bankCode: null,
    payCode: null,
    barcodes: null,
    paymentType: null,
    reviewNotice: null,
  };
}

function sessionEvent(tradeNo: string, amountTotal = 10_000, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: "evt_test",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_session",
        object: "checkout.session",
        payment_status: "paid",
        currency: "twd",
        amount_total: amountTotal,
        client_reference_id: tradeNo,
        metadata: { merchantTradeNo: tradeNo, donationId: tradeNo },
        ...extra,
      },
    },
  });
}

function signed(raw: string, secret = WEBHOOK_SECRET, skewSeconds = 0): { body: string; signature: string } {
  const timestamp = String(Math.floor(Date.now() / 1000) + skewSeconds);
  return { body: raw, signature: `t=${timestamp},v1=${signStripeWebhook(secret, timestamp, raw)}` };
}

async function armStripe(app: Hono<SessionEnv>): Promise<string> {
  const cookie = await setupOperator(app);
  const enabled = await app.request("/api/plugins/official.stripe-checkout/enabled", {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, cookie, "content-type": "application/json" },
    body: JSON.stringify({ enabled: true }),
  });
  assert.equal(enabled.status, 200);
  const saved = await app.request("/api/payment-providers/stripe", {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, cookie, "content-type": "application/json" },
    body: JSON.stringify({ secretKey: SECRET_KEY, webhookSecret: WEBHOOK_SECRET }),
  });
  assert.equal(saved.status, 200);
  const savedText = JSON.stringify(await saved.json());
  assert.equal(savedText.includes(SECRET_KEY), false);
  assert.equal(savedText.includes(WEBHOOK_SECRET), false);
  return cookie;
}

test("stripe checkout charges twd cents and the webhook settles once", async () => {
  await withStripeFetch(async () => {
  const { app, ledger, bus } = createTestApp();
  const events: AnyS4nEvent[] = [];
  bus.subscribe((event) => events.push(event));
  await armStripe(app);

  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify({ id: "cs_test_123", url: "https://checkout.stripe.com/c/pay/cs_test_123" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const response = await app.request("/api/donations", {
      method: "POST",
      headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        pluginId: "official.stripe-checkout",
        amountMinor: 100,
        currency: "TWD",
        donorName: "小光",
        message: "這則留言不該進金流",
      }),
    });
    const body = (await response.json()) as {
      donationId: string;
      checkout: { action: string; fields: Record<string, string> };
    };
    assert.equal(response.status, 201);
    assert.equal(JSON.stringify(body).includes(SECRET_KEY), false);
    assert.equal(JSON.stringify(body).includes("這則留言不該進金流"), false);
    assert.equal(body.checkout.action, "https://checkout.stripe.com/c/pay/cs_test_123");
    assert.deepEqual(body.checkout.fields, {});
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.ok(call);
    assert.equal(call.url, "https://api.stripe.com/v1/checkout/sessions");
    const headers = new Headers(call.init?.headers);
    assert.equal(headers.get("authorization"), `Bearer ${SECRET_KEY}`);
    assert.equal(headers.get("stripe-version"), "2026-11-18.endive");
    assert.equal(headers.get("idempotency-key"), body.donationId);
    const params = new URLSearchParams(String(call.init?.body));
    assert.equal(params.get("mode"), "payment");
    assert.equal(params.get("line_items[0][price_data][currency]"), "twd");
    assert.equal(params.get("line_items[0][price_data][unit_amount]"), "10000");
    assert.equal(params.get("line_items[0][price_data][product_data][name]"), "贊助");
    assert.equal(params.get("client_reference_id"), body.donationId);
    assert.equal(params.get("metadata[merchantTradeNo]"), body.donationId);
    assert.equal(params.get("metadata[donationId]"), body.donationId);
    assert.equal(params.get("success_url"), `${TEST_ORIGIN}/donate/result?tradeNo=${body.donationId}`);
    assert.equal(params.get("cancel_url"), `${TEST_ORIGIN}/donate`);
    assert.equal(params.has("payment_method_types"), false);
    assert.match(params.get("integration_identifier") ?? "", /^s4n-donate-[a-z]{8}$/);
    assert.equal((await ledger.getById(body.donationId))?.status, "created");
    assert.equal((await ledger.getById(body.donationId))?.amountMinor, 100);

    const raw = sessionEvent(body.donationId, 10_000);
    const first = signed(raw);
    const paid = await app.request("/api/payments/stripe/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": first.signature },
      body: first.body,
    });
    assert.equal(paid.status, 200);
    const paidBody = (await paid.json()) as { status?: string };
    assert.equal(paidBody.status, "recorded");
    assert.equal((await ledger.getById(body.donationId))?.status, "succeeded");
    assert.equal((await ledger.getById(body.donationId))?.providerRef, "cs_test_session");
    assert.equal(events.filter((event) => event.type === "s4n.donation.succeeded").length, 1);
    assert.equal(events.filter((event) => event.type === "s4n.donation.created").length, 1);

    const again = signed(raw);
    const duplicate = await app.request("/api/payments/stripe/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": again.signature },
      body: again.body,
    });
    assert.equal(duplicate.status, 200);
    assert.equal(((await duplicate.json()) as { status?: string }).status, "duplicate");
    assert.equal(events.filter((event) => event.type === "s4n.donation.succeeded").length, 1);
  } finally {
    globalThis.fetch = original;
  }
  });
});

test("stripe webhooks reject bad signatures and amount mismatches, and ignore other events", async () => {
  const trade = "c".repeat(20);
  const ledger = createMemoryLedger([order(trade, 100)]);
  const { app } = createTestApp({ ledger });
  await armStripe(app);

  const raw = sessionEvent(trade, 10_000);
  const tampered = signed(raw);
  const badBody = await app.request("/api/payments/stripe/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": tampered.signature },
    body: `${tampered.body} `,
  });
  assert.equal(badBody.status, 400);
  assert.equal((await ledger.getById(trade))?.status, "created");

  const wrong = signed(raw, "whsec_other");
  const wrongSecret = await app.request("/api/payments/stripe/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": wrong.signature },
    body: wrong.body,
  });
  assert.equal(wrongSecret.status, 400);

  const expired = signed(raw, WEBHOOK_SECRET, -301);
  const expiredStamp = await app.request("/api/payments/stripe/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": expired.signature },
    body: expired.body,
  });
  assert.equal(expiredStamp.status, 400);
  assert.equal((await ledger.getById(trade))?.status, "created");

  const mismatch = signed(sessionEvent(trade, 5_000));
  const amount = await app.request("/api/payments/stripe/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": mismatch.signature },
    body: mismatch.body,
  });
  assert.equal(amount.status, 409);
  assert.equal(((await amount.json()) as { error?: string }).error, "amount_mismatch");
  assert.equal((await ledger.getById(trade))?.status, "created");

  const usd = signed(sessionEvent(trade, 10_000, { currency: "usd" }));
  const currency = await app.request("/api/payments/stripe/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": usd.signature },
    body: usd.body,
  });
  assert.equal(currency.status, 409);
  assert.equal((await ledger.getById(trade))?.status, "created");

  const other = JSON.stringify({ id: "evt_other", type: "charge.succeeded", data: { object: { id: "ch_1" } } });
  const ignored = signed(other);
  const skip = await app.request("/api/payments/stripe/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": ignored.signature },
    body: ignored.body,
  });
  assert.equal(skip.status, 200);
  assert.deepEqual(await skip.json(), { received: true });
  assert.equal((await ledger.getById(trade))?.status, "created");

  const unpaid = signed(sessionEvent(trade, 10_000, { payment_status: "unpaid" }));
  const waiting = await app.request("/api/payments/stripe/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": unpaid.signature },
    body: unpaid.body,
  });
  assert.equal(waiting.status, 200);
  assert.deepEqual(await waiting.json(), { received: true });
  assert.equal((await ledger.getById(trade))?.status, "created");
});

test("stripe checkout accepts a custom domain session url", async () => {
  await withStripeFetch(async () => {
    const { app, ledger } = createTestApp();
    await armStripe(app);
    const sessionUrl = "https://pay.example.com/c/pay/cs_live_123#session";
    const original = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ id: "cs_live_123", url: sessionUrl }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    try {
      const response = await app.request("/api/donations", {
        method: "POST",
        headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({
          pluginId: "official.stripe-checkout",
          amountMinor: 100,
          currency: "TWD",
          donorName: "小光",
          message: "謝謝",
        }),
      });
      const body = (await response.json()) as { donationId: string; checkout: { action: string; fields: Record<string, string> } };
      assert.equal(response.status, 201);
      assert.equal(body.checkout.action, sessionUrl);
      assert.deepEqual(body.checkout.fields, {});
      assert.equal((await ledger.getById(body.donationId))?.status, "created");
      assert.equal(JSON.stringify(body).includes(SECRET_KEY), false);
    } finally {
      globalThis.fetch = original;
    }
  });
});

test("stripe checkout logs a rejected session url without the secret and fails the order", async () => {
  await withStripeFetch(async () => {
    const { app, ledger } = createTestApp();
    await armStripe(app);
    const logged: unknown[][] = [];
    const originalFetch = globalThis.fetch;
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            type: "invalid_request_error",
            code: "parameter_missing",
            param: "line_items",
            message: `Missing line items ${SECRET_KEY}`,
          },
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      );
    try {
      const response = await app.request("/api/donations", {
        method: "POST",
        headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({
          pluginId: "official.stripe-checkout",
          amountMinor: 100,
          currency: "TWD",
          donorName: "小光",
          message: "謝謝",
        }),
      });
      const body = (await response.json()) as { error?: string };
      assert.equal(response.status, 500);
      assert.equal(body.error, "donation_failed");
      assert.equal((await ledger.listRecent(5, "failed")).length, 1);
      const text = JSON.stringify(logged);
      assert.equal(text.includes(SECRET_KEY), false);
      assert.match(text, /parameter_missing/);
      assert.match(text, /"status":400/);
      assert.match(text, /Missing line items/);
    } finally {
      globalThis.fetch = originalFetch;
      console.error = originalError;
    }
  });
});

test("stripe checkout rejects an unsafe session url and logs only the host and path", async () => {
  await withStripeFetch(async () => {
    const { app, ledger } = createTestApp();
    await armStripe(app);
    const logged: unknown[][] = [];
    const originalFetch = globalThis.fetch;
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ url: `https://127.0.0.1/c/pay/cs_1?key=${SECRET_KEY}#frag` }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    try {
      const response = await app.request("/api/donations", {
        method: "POST",
        headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({
          pluginId: "official.stripe-checkout",
          amountMinor: 100,
          currency: "TWD",
          donorName: "小光",
          message: "謝謝",
        }),
      });
      const body = (await response.json()) as { error?: string };
      assert.equal(response.status, 500);
      assert.equal(body.error, "donation_failed");
      assert.equal((await ledger.listRecent(5, "failed")).length, 1);
      const text = JSON.stringify(logged);
      assert.equal(text.includes(SECRET_KEY), false);
      assert.equal(text.includes("key="), false);
      assert.equal(text.includes("#frag"), false);
      assert.match(text, /127\.0\.0\.1/);
      assert.match(text, /\/c\/pay\/cs_1/);
    } finally {
      globalThis.fetch = originalFetch;
      console.error = originalError;
    }
  });
});
