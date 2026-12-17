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
const LOG_TEXT_LIMIT = 300;

export type StripeCheckoutLogger = (
  event: string,
  details: Readonly<Record<string, string | number | boolean | null>>,
) => void;

function defaultStripeLogger(
  event: string,
  details: Readonly<Record<string, string | number | boolean | null>>,
): void {
  console.error(event, details);
}

/** Official worker entry. The core calls this. The plugin cannot see the ledger. */
export function createProvider(options?: {
  fetchImpl?: typeof fetch;
  logger?: StripeCheckoutLogger;
}): PaymentProvider {
  const injectedFetch = options?.fetchImpl;
  const logger = options?.logger ?? defaultStripeLogger;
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
      const fetchImpl = injectedFetch ?? globalThis.fetch;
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
      } catch (error) {
        logger("[stripe-checkout] request_failed", {
          orderId: input.orderId,
          message: safeLogText(error instanceof Error ? error.message : "network_error", secretKey),
        });
        throw new Error("stripe_checkout_failed");
      }
      if (!response.ok) {
        const raw = await response.text().catch(() => "");
        const stripeError = readStripeError(raw, secretKey);
        logger("[stripe-checkout] response_failed", {
          orderId: input.orderId,
          status: response.status,
          type: stripeError.type,
          code: stripeError.code,
          param: stripeError.param,
          message: stripeError.message,
        });
        if (response.status === 401 || response.status === 403) throw new PaymentConfigError();
        throw new Error("stripe_checkout_failed");
      }
      let payload: unknown;
      try {
        payload = (await response.json()) as unknown;
      } catch {
        throw new Error("stripe_checkout_failed");
      }
      const url = isRecord(payload) ? payload.url : undefined;
      if (typeof url !== "string" || !isStripeCheckoutUrl(url)) {
        const target = describeCheckoutTarget(url, secretKey);
        logger("[stripe-checkout] invalid_checkout_url", {
          orderId: input.orderId,
          hasUrl: typeof url === "string",
          host: target.host,
          pathname: target.pathname,
        });
        throw new Error("stripe_checkout_failed");
      }
      return { form: { action: url, fields: {} } };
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

function safeLogText(value: string, secretKey: string, limit = LOG_TEXT_LIMIT): string {
  let text = value;
  if (secretKey !== "") text = text.split(secretKey).join("[redacted]");
  text = text.replace(/authorization\s*[:=]\s*\S+/gi, "[redacted]");
  text = text.replace(/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]+|\bwhsec_[A-Za-z0-9]+|Bearer\s+\S+/gi, "[redacted]");
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}…`;
}

function readField(value: unknown, secretKey: string): string | null {
  if (typeof value !== "string") return null;
  return safeLogText(value, secretKey, 120);
}

function readStripeError(
  raw: string,
  secretKey: string,
): { type: string | null; code: string | null; param: string | null; message: string | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { type: null, code: null, param: null, message: safeLogText(raw, secretKey) };
  }
  if (!isRecord(parsed)) return { type: null, code: null, param: null, message: null };
  const source = isRecord(parsed.error) ? parsed.error : parsed;
  return {
    type: readField(source.type, secretKey),
    code: readField(source.code, secretKey),
    param: readField(source.param, secretKey),
    message: readField(source.message, secretKey),
  };
}

function describeCheckoutTarget(
  value: unknown,
  secretKey: string,
): { host: string | null; pathname: string | null } {
  if (typeof value !== "string") return { host: null, pathname: null };
  try {
    const url = new URL(value);
    return {
      host: safeLogText(url.hostname, secretKey, 253),
      pathname: safeLogText(url.pathname, secretKey, 200),
    };
  } catch {
    return { host: null, pathname: null };
  }
}
