import assert from "node:assert/strict";
import { test } from "node:test";
import {
  STRIPE_SIGNATURE_TOLERANCE_SECONDS,
  interpretStripeEvent,
  signStripeWebhook,
  verifyStripeSignature,
} from "./webhook.js";

const SECRET = "whsec_test_secret";
const NOW = new Date("2026-06-01T00:00:00.000Z");
const TRADE = "ab".repeat(10);

function header(rawBody: string, secret = SECRET, timestamp = String(Math.floor(NOW.getTime() / 1000))): string {
  return `t=${timestamp},v1=${signStripeWebhook(secret, timestamp, rawBody)}`;
}

function paidBody(overrides: Record<string, unknown> = {}): string {
  const session = {
    id: "cs_test_session",
    object: "checkout.session",
    payment_status: "paid",
    currency: "twd",
    amount_total: 10_000,
    client_reference_id: TRADE,
    metadata: { merchantTradeNo: TRADE, donationId: TRADE },
    ...overrides,
  };
  return JSON.stringify({
    id: "evt_test",
    type: "checkout.session.completed",
    data: { object: session },
  });
}

test("a valid signature matches and a tampered body, wrong secret, or expired timestamp does not", () => {
  const raw = paidBody();
  const timestamp = String(Math.floor(NOW.getTime() / 1000));
  assert.equal(
    verifyStripeSignature({ rawBody: raw, header: header(raw), secret: SECRET, now: NOW }),
    true,
  );
  assert.equal(
    verifyStripeSignature({ rawBody: `${raw} `, header: header(raw), secret: SECRET, now: NOW }),
    false,
  );
  assert.equal(
    verifyStripeSignature({ rawBody: raw, header: header(raw, "whsec_other"), secret: SECRET, now: NOW }),
    false,
  );
  const expired = String(Math.floor(NOW.getTime() / 1000) - STRIPE_SIGNATURE_TOLERANCE_SECONDS - 1);
  assert.equal(
    verifyStripeSignature({ rawBody: raw, header: header(raw, SECRET, expired), secret: SECRET, now: NOW }),
    false,
  );
  const future = String(Math.floor(NOW.getTime() / 1000) + STRIPE_SIGNATURE_TOLERANCE_SECONDS + 1);
  assert.equal(
    verifyStripeSignature({ rawBody: raw, header: header(raw, SECRET, future), secret: SECRET, now: NOW }),
    false,
  );
  const edge = String(Math.floor(NOW.getTime() / 1000) - STRIPE_SIGNATURE_TOLERANCE_SECONDS);
  assert.equal(
    verifyStripeSignature({ rawBody: raw, header: header(raw, SECRET, edge), secret: SECRET, now: NOW }),
    true,
  );
  assert.equal(
    verifyStripeSignature({ rawBody: raw, header: `t=${timestamp},v1=abcd`, secret: SECRET, now: NOW }),
    false,
  );
  assert.equal(verifyStripeSignature({ rawBody: raw, header: undefined, secret: SECRET, now: NOW }), false);
  assert.equal(signStripeWebhook(SECRET, timestamp, raw).length, 64);
});

test("paid twd sessions settle in dollars and other events are ignored or rejected", () => {
  const raw = paidBody();
  const paid = interpretStripeEvent({ rawBody: raw, header: header(raw), secret: SECRET, now: NOW });
  assert.deepEqual(paid, {
    ok: true,
    outcome: "paid",
    orderId: TRADE,
    providerRef: "cs_test_session",
    amountMinor: 100,
  });
  assert.equal(paid.ok && paid.outcome === "paid" ? paid.amountMinor * 100 : 0, 10_000);

  const clientOnly = paidBody({ metadata: {} });
  const fromClient = interpretStripeEvent({
    rawBody: clientOnly,
    header: header(clientOnly),
    secret: SECRET,
    now: NOW,
  });
  assert.equal(fromClient.ok && fromClient.outcome === "paid" ? fromClient.orderId : "", TRADE);

  const ignoredRaw = JSON.stringify({ id: "evt_other", type: "charge.succeeded", data: { object: {} } });
  const ignored = interpretStripeEvent({ rawBody: ignoredRaw, header: header(ignoredRaw), secret: SECRET, now: NOW });
  assert.deepEqual(ignored, { ok: true, outcome: "ignored" });

  const unpaid = paidBody({ payment_status: "unpaid" });
  const waiting = interpretStripeEvent({ rawBody: unpaid, header: header(unpaid), secret: SECRET, now: NOW });
  assert.deepEqual(waiting, { ok: true, outcome: "ignored" });

  const usd = paidBody({ currency: "usd" });
  const wrongCurrency = interpretStripeEvent({ rawBody: usd, header: header(usd), secret: SECRET, now: NOW });
  assert.equal(wrongCurrency.ok && wrongCurrency.outcome === "paid" ? wrongCurrency.amountMinor : 0, -1);

  const cents = paidBody({ amount_total: 10_050 });
  const odd = interpretStripeEvent({ rawBody: cents, header: header(cents), secret: SECRET, now: NOW });
  assert.equal(odd.ok && odd.outcome === "paid" ? odd.amountMinor : 0, -1);

  const clash = paidBody({ client_reference_id: "b".repeat(20) });
  const malformed = interpretStripeEvent({ rawBody: clash, header: header(clash), secret: SECRET, now: NOW });
  assert.deepEqual(malformed, { ok: false, reason: "malformed" });

  const tampered = interpretStripeEvent({ rawBody: `${raw} `, header: header(raw), secret: SECRET, now: NOW });
  assert.deepEqual(tampered, { ok: false, reason: "invalid_signature" });
});
