import { PaymentConfigError, type PaymentProvider } from "s4n-donate-system-2.0-plugin-sdk";
import { manifest } from "./manifest.js";
import {
  STRIPE_API_VERSION,
  STRIPE_CHECKOUT_URL,
  buildCheckoutSessionBody,
  createIntegrationIdentifier,
  isStripeCheckoutUrl,
} from "./session.js";
import { interpretStripeEvent, stripeSignatureHeader } from "./webhook.js";

export { manifest };
export {
  STRIPE_API_VERSION,
  buildCheckoutSessionBody,
  createIntegrationIdentifier,
  isStripeCheckoutUrl,
  twdUnitAmount,
} from "./session.js";
export {
  STRIPE_SIGNATURE_TOLERANCE_SECONDS,
  interpretStripeEvent,
  signStripeWebhook,
  verifyStripeSignature,
} from "./webhook.js";

const HOLD_MS = 24 * 60 * 60 * 1000;

/** Official worker entry. The core calls this. The plugin cannot see the ledger. */
export function createProvider(options?: { fetchImpl?: typeof fetch }): PaymentProvider {
  return {
    pluginId: manifest.id,
    provisionalExpiry(at) {
      return new Date(at.getTime() + HOLD_MS).toISOString();
    },
    async createPayment(input, material) {
      const secretKey = material.secrets.secretKey?.trim() ?? "";
      if (secretKey === "" || input.successUrl === undefined || input.cancelUrl === undefined) {
        throw new PaymentConfigError();
      }
      const productName = input.itemName?.trim() || "贊助";
      const body = buildCheckoutSessionBody({
        amountTwd: input.amountMinor,
        merchantTradeNo: input.orderId,
        donationId: input.orderId,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        productName,
        integrationIdentifier: createIntegrationIdentifier(),
      });
      const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
      let response: Response;
      try {
        response = await fetchImpl(STRIPE_CHECKOUT_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${secretKey}`,
            "Content-Type": "application/x-www-form-urlencoded",
            "Stripe-Version": STRIPE_API_VERSION,
            "Idempotency-Key": input.orderId,
          },
          body,
        });
      } catch {
        throw new Error("stripe_checkout_failed");
      }
      if (!response.ok) {
        await response.text().catch(() => "");
        if (response.status === 401 || response.status === 403) throw new PaymentConfigError();
        throw new Error("stripe_checkout_failed");
      }
      let payload: unknown;
      try {
        payload = (await response.json()) as unknown;
      } catch {
        throw new Error("stripe_checkout_failed");
      }
      if (!isRecord(payload) || typeof payload.url !== "string" || !isStripeCheckoutUrl(payload.url)) {
        throw new Error("stripe_checkout_failed");
      }
      return { form: { action: payload.url, fields: {} } };
    },
    async verifyCallback(input, material) {
      return interpretStripeEvent({
        rawBody: input.rawBody,
        header: stripeSignatureHeader(input.headers),
        secret: material.secrets.webhookSecret ?? "",
        now: new Date(),
      });
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
