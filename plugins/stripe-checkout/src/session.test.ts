import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCheckoutSessionBody, createIntegrationIdentifier, isStripeCheckoutUrl, twdUnitAmount } from "./session.js";

test("twd unit_amount is the dollar amount times 100", () => {
  assert.equal(twdUnitAmount(1), 100);
  assert.equal(twdUnitAmount(30), 3_000);
  assert.equal(twdUnitAmount(100), 10_000);
  assert.equal(twdUnitAmount(250), 25_000);
  assert.throws(() => twdUnitAmount(0));
  assert.throws(() => twdUnitAmount(1.5));
});

test("checkout session body uses twd cents, trade metadata, and no payment_method_types", () => {
  const body = buildCheckoutSessionBody({
    amountTwd: 100,
    merchantTradeNo: "a".repeat(20),
    donationId: "a".repeat(20),
    successUrl: "https://donate.example/donate/result?tradeNo=" + "a".repeat(20),
    cancelUrl: "https://donate.example/donate",
    productName: "贊助",
    integrationIdentifier: "s4n-donate-abcdefgh",
  });
  assert.equal(body.get("mode"), "payment");
  assert.equal(body.get("client_reference_id"), "a".repeat(20));
  assert.equal(body.get("success_url"), "https://donate.example/donate/result?tradeNo=" + "a".repeat(20));
  assert.equal(body.get("cancel_url"), "https://donate.example/donate");
  assert.equal(body.get("line_items[0][price_data][currency]"), "twd");
  assert.equal(body.get("line_items[0][price_data][unit_amount]"), "10000");
  assert.equal(body.get("line_items[0][price_data][product_data][name]"), "贊助");
  assert.equal(body.get("line_items[0][quantity]"), "1");
  assert.equal(body.get("metadata[merchantTradeNo]"), "a".repeat(20));
  assert.equal(body.get("metadata[donationId]"), "a".repeat(20));
  assert.equal(body.get("integration_identifier"), "s4n-donate-abcdefgh");
  assert.equal(body.get("locale"), "zh-TW");
  assert.equal(body.get("submit_type"), "donate");
  assert.equal(body.has("payment_method_types"), false);
  assert.equal(body.toString().includes("payment_method_types"), false);
  assert.match(createIntegrationIdentifier(), /^s4n-donate-[a-z]{8}$/);
});

test("checkout urls accept stripe and custom domains, and reject unsafe hosts", () => {
  assert.equal(isStripeCheckoutUrl("https://checkout.stripe.com/c/pay/cs_test_123"), true);
  assert.equal(isStripeCheckoutUrl("https://checkout.stripe.com/pay/cs_test_123"), true);
  assert.equal(isStripeCheckoutUrl("https://pay.example.com/c/pay/cs_live_123#session"), true);
  assert.equal(isStripeCheckoutUrl("http://checkout.stripe.com/c/pay/cs_1"), false);
  assert.equal(isStripeCheckoutUrl("http://pay.example.com/c/pay/cs_1"), false);
  assert.equal(isStripeCheckoutUrl("https://user:pass@pay.example.com/c/pay/cs_1"), false);
  assert.equal(isStripeCheckoutUrl("https://user:pass@checkout.stripe.com/c/pay/cs_1"), false);
  assert.equal(isStripeCheckoutUrl("https://localhost/c/pay/cs_1"), false);
  assert.equal(isStripeCheckoutUrl("https://127.0.0.1/c/pay/cs_1"), false);
  assert.equal(isStripeCheckoutUrl("https://[::1]/c/pay/cs_1"), false);
  assert.equal(isStripeCheckoutUrl("https://stripe/c/pay/cs_1"), false);
  assert.equal(isStripeCheckoutUrl("https://pay.example.com/other"), false);
  assert.equal(isStripeCheckoutUrl("not a url"), false);
});
