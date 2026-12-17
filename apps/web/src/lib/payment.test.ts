import assert from "node:assert/strict";
import { test } from "node:test";
import { isPaymentAction, isStripeCheckout } from "./payment.ts";

test("stripe checkout accepts the hosted host and custom domains", () => {
  assert.equal(isStripeCheckout("https://checkout.stripe.com/c/pay/cs_test_123"), true);
  assert.equal(isStripeCheckout("https://checkout.stripe.com/pay/cs_test_123"), true);
  assert.equal(isStripeCheckout("https://pay.example.com/c/pay/cs_live_123#session"), true);
});

test("stripe checkout rejects unsafe or non-session urls", () => {
  assert.equal(isStripeCheckout("http://checkout.stripe.com/c/pay/cs_1"), false);
  assert.equal(isStripeCheckout("http://pay.example.com/c/pay/cs_1"), false);
  assert.equal(isStripeCheckout("https://user:pass@pay.example.com/c/pay/cs_1"), false);
  assert.equal(isStripeCheckout("https://user:pass@checkout.stripe.com/c/pay/cs_1"), false);
  assert.equal(isStripeCheckout("https://localhost/c/pay/cs_1"), false);
  assert.equal(isStripeCheckout("https://127.0.0.1/c/pay/cs_1"), false);
  assert.equal(isStripeCheckout("https://[::1]/c/pay/cs_1"), false);
  assert.equal(isStripeCheckout("https://stripe/c/pay/cs_1"), false);
  assert.equal(isStripeCheckout("https://pay.example.com/other"), false);
  assert.equal(isStripeCheckout("not a url"), false);
});

test("custom domain stripe urls are not treated as an ecpay or opay form post", () => {
  const custom = "https://pay.example.com/c/pay/cs_live_123#session";
  assert.equal(isStripeCheckout(custom), true);
  assert.equal(isPaymentAction(custom), false);
});
