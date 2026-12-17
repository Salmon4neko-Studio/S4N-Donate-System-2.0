import assert from "node:assert/strict";
import { test } from "node:test";
import { PaymentConfigError, type CreatePaymentInput, type ProviderMaterial } from "s4n-donate-system-2.0-plugin-sdk";
import { createProvider, type StripeCheckoutLogger } from "./index.js";

const SECRET_KEY = "sk_test_example";

const input: CreatePaymentInput = {
  orderId: "order_123",
  amountMinor: 100,
  currency: "TWD",
  callbackUrl: "https://donate.example/api/payments/official.stripe-checkout/callback",
  returnUrl: "https://donate.example/api/payments/official.stripe-checkout/return",
  clientBackUrl: "https://donate.example/donate/cancelled",
  paymentInfoUrl: "https://donate.example/api/payments/official.stripe-checkout/payment-info",
  clientRedirectUrl: "https://donate.example/api/payments/official.stripe-checkout/payment-redirect",
  successUrl: "https://donate.example/donate/result?tradeNo=order_123",
  cancelUrl: "https://donate.example/donate",
  itemName: "贊助",
};

const material: ProviderMaterial = {
  secrets: { secretKey: SECRET_KEY, webhookSecret: "whsec_example" },
  settings: {},
};

function captureLogger(): { logger: StripeCheckoutLogger; entries: Array<{ event: string; details: unknown }> } {
  const entries: Array<{ event: string; details: unknown }> = [];
  const logger: StripeCheckoutLogger = (event, details) => {
    entries.push({ event, details: { ...details } });
  };
  return { logger, entries };
}

function loggedText(entries: Array<{ event: string; details: unknown }>): string {
  return JSON.stringify(entries);
}

test("custom domain checkout urls are returned and not logged", async () => {
  const { logger, entries } = captureLogger();
  const sessionUrl = "https://pay.example.com/c/pay/cs_live_123#session";
  const provider = createProvider({
    logger,
    fetchImpl: async () => Response.json({ id: "cs_live_123", url: sessionUrl }),
  });
  const created = await provider.createPayment(input, material);
  assert.equal(created.form.action, sessionUrl);
  assert.deepEqual(created.form.fields, {});
  assert.deepEqual(entries, []);
});

test("a non-ok stripe response logs status, code, and message without the secret", async () => {
  const { logger, entries } = captureLogger();
  const provider = createProvider({
    logger,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: {
            type: "invalid_request_error",
            code: "parameter_missing",
            param: "line_items",
            message: `Missing line items for ${SECRET_KEY}`,
            request_log: `Authorization: Bearer ${SECRET_KEY}`,
          },
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      ),
  });
  await assert.rejects(() => provider.createPayment(input, material), (error: unknown) => {
    return error instanceof Error && error.message === "stripe_checkout_failed";
  });
  assert.equal(entries.length, 1);
  const entry = entries[0];
  assert.ok(entry);
  assert.equal(entry.event, "[stripe-checkout] response_failed");
  assert.deepEqual(entry.details, {
    orderId: "order_123",
    status: 400,
    type: "invalid_request_error",
    code: "parameter_missing",
    param: "line_items",
    message: "Missing line items for [redacted]",
  });
  assert.equal(loggedText(entries).includes(SECRET_KEY), false);
  assert.equal(loggedText(entries).toLowerCase().includes("bearer"), false);
});

test("auth failures are logged and thrown as payment config errors", async () => {
  const { logger, entries } = captureLogger();
  const provider = createProvider({
    logger,
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: { type: "invalid_request_error", code: "api_key_invalid", message: "Invalid API key" } }), {
        status: 401,
      }),
  });
  await assert.rejects(() => provider.createPayment(input, material), (error: unknown) => error instanceof PaymentConfigError);
  assert.equal(entries.length, 1);
  const details = entries[0]?.details as { status?: number; code?: string; message?: string };
  assert.equal(details.status, 401);
  assert.equal(details.code, "api_key_invalid");
  assert.equal(details.message, "Invalid API key");
  assert.equal(loggedText(entries).includes(SECRET_KEY), false);
});

test("an invalid checkout url logs only host and pathname", async () => {
  const { logger, entries } = captureLogger();
  const provider = createProvider({
    logger,
    fetchImpl: async () =>
      Response.json({
        url: `https://user:pass@pay.example.com/other?session=${SECRET_KEY}#frag`,
      }),
  });
  await assert.rejects(() => provider.createPayment(input, material), (error: unknown) => {
    return error instanceof Error && error.message === "stripe_checkout_failed";
  });
  assert.deepEqual(entries, [
    {
      event: "[stripe-checkout] invalid_checkout_url",
      details: {
        orderId: "order_123",
        hasUrl: true,
        host: "pay.example.com",
        pathname: "/other",
      },
    },
  ]);
  const text = loggedText(entries);
  assert.equal(text.includes(SECRET_KEY), false);
  assert.equal(text.includes("session="), false);
  assert.equal(text.includes("#frag"), false);
  assert.equal(text.includes("user:pass"), false);
});

test("a missing checkout url is logged without a host", async () => {
  const { logger, entries } = captureLogger();
  const provider = createProvider({
    logger,
    fetchImpl: async () => Response.json({ id: "cs_test_123" }),
  });
  await assert.rejects(() => provider.createPayment(input, material), /stripe_checkout_failed/);
  assert.deepEqual(entries, [
    {
      event: "[stripe-checkout] invalid_checkout_url",
      details: { orderId: "order_123", hasUrl: false, host: null, pathname: null },
    },
  ]);
});

test("network errors log a redacted message and the default logger is console.error", async () => {
  const seen: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    seen.push(args);
  };
  try {
    const provider = createProvider({
      fetchImpl: async () => {
        throw new Error(`connect ECONNRESET Authorization: Bearer ${SECRET_KEY}`);
      },
    });
    await assert.rejects(() => provider.createPayment(input, material), /stripe_checkout_failed/);
  } finally {
    console.error = original;
  }
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.[0], "[stripe-checkout] request_failed");
  const details = seen[0]?.[1] as { orderId?: string; message?: string };
  assert.equal(details.orderId, "order_123");
  assert.equal(details.message?.includes(SECRET_KEY), false);
  assert.equal(JSON.stringify(seen).includes(SECRET_KEY), false);
  assert.equal(JSON.stringify(seen).toLowerCase().includes("bearer"), false);
});

test("a non-json stripe error truncates the body and still omits the secret", async () => {
  const { logger, entries } = captureLogger();
  const noise = `upstream ${SECRET_KEY} ${"x".repeat(400)}`;
  const provider = createProvider({
    logger,
    fetchImpl: async () => new Response(noise, { status: 502 }),
  });
  await assert.rejects(() => provider.createPayment(input, material), /stripe_checkout_failed/);
  const details = entries[0]?.details as { status?: number; type?: string | null; message?: string };
  assert.equal(details.status, 502);
  assert.equal(details.type, null);
  assert.equal(typeof details.message, "string");
  assert.ok((details.message ?? "").length < noise.length);
  assert.equal(loggedText(entries).includes(SECRET_KEY), false);
});
