import { randomBytes } from "node:crypto";

/** Checkout Sessions API version. Dynamic payment methods stay on; do not send payment_method_types. */
export const STRIPE_API_VERSION = "2026-11-18.endive";

export const STRIPE_CHECKOUT_URL = "https://api.stripe.com/v1/checkout/sessions";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

/**
 * Stripe treats `twd` as a two-decimal currency.
 * NT$100 is `unit_amount` 10000, not 100.
 */
export function twdUnitAmount(amountTwd: number): number {
  if (!Number.isSafeInteger(amountTwd) || amountTwd < 1) {
    throw new Error("amount_invalid");
  }
  const unit = amountTwd * 100;
  if (!Number.isSafeInteger(unit)) throw new Error("amount_invalid");
  return unit;
}

export function createIntegrationIdentifier(): string {
  const bytes = randomBytes(8);
  let suffix = "";
  for (const byte of bytes) suffix += LETTERS[byte % LETTERS.length];
  return `s4n-donate-${suffix}`;
}

export function buildCheckoutSessionBody(input: {
  amountTwd: number;
  merchantTradeNo: string;
  donationId: string;
  successUrl: string;
  cancelUrl: string;
  productName: string;
  integrationIdentifier: string;
}): URLSearchParams {
  const params = new URLSearchParams();
  params.set("mode", "payment");
  params.set("client_reference_id", input.merchantTradeNo);
  params.set("success_url", input.successUrl);
  params.set("cancel_url", input.cancelUrl);
  params.set("locale", "zh-TW");
  params.set("submit_type", "donate");
  params.set("line_items[0][quantity]", "1");
  params.set("line_items[0][price_data][currency]", "twd");
  params.set("line_items[0][price_data][unit_amount]", String(twdUnitAmount(input.amountTwd)));
  params.set("line_items[0][price_data][product_data][name]", input.productName);
  params.set("metadata[merchantTradeNo]", input.merchantTradeNo);
  params.set("metadata[donationId]", input.donationId);
  params.set("integration_identifier", input.integrationIdentifier);
  return params;
}

export function isStripeCheckoutUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "checkout.stripe.com";
  } catch {
    return false;
  }
}
