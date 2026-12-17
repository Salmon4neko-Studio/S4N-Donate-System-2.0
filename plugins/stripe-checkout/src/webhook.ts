import { createHmac, timingSafeEqual } from "node:crypto";
import type { CallbackVerification } from "s4n-donate-system-2.0-plugin-sdk";

export const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

const MAX_BODY_CHARS = 256 * 1024;
const TRADE_NO = /^[a-f0-9]{20}$/;

export function signStripeWebhook(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
}

export function verifyStripeSignature(options: {
  rawBody: string;
  header: string | undefined;
  secret: string;
  now: Date;
  toleranceSeconds?: number;
}): boolean {
  if (options.secret === "" || options.header === undefined || options.header.trim() === "") return false;
  const parsed = parseSignatureHeader(options.header);
  if (parsed === null) return false;
  const tolerance = options.toleranceSeconds ?? STRIPE_SIGNATURE_TOLERANCE_SECONDS;
  const nowSeconds = Math.floor(options.now.getTime() / 1000);
  if (Math.abs(nowSeconds - parsed.timestamp) > tolerance) return false;
  const expected = signStripeWebhook(options.secret, parsed.timestampRaw, options.rawBody);
  const expectedBuf = Buffer.from(expected, "utf8");
  for (const candidate of parsed.v1) {
    const got = Buffer.from(candidate.toLowerCase(), "utf8");
    if (got.length !== expectedBuf.length) continue;
    if (timingSafeEqual(got, expectedBuf)) return true;
  }
  return false;
}

/**
 * Verify the raw body first, then interpret the JSON.
 * Unrelated event types are ignored. A paid Checkout Session reports the
 * TWD dollar amount (`amount_total / 100`) so the core can compare it with the ledger.
 * A non-TWD currency, or a total that is not an integer number of NT$1, is reported
 * as amount -1 and the core rejects it.
 */
export function interpretStripeEvent(input: {
  rawBody: string;
  header: string | undefined;
  secret: string;
  now: Date;
}): CallbackVerification {
  if (input.rawBody.length > MAX_BODY_CHARS) return { ok: false, reason: "malformed" };
  const signed = verifyStripeSignature({
    rawBody: input.rawBody,
    header: input.header,
    secret: input.secret,
    now: input.now,
  });
  if (!signed) return { ok: false, reason: "invalid_signature" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.rawBody) as unknown;
  } catch {
    return { ok: false, reason: "malformed" };
  }
  return readSignedEvent(parsed);
}

export function stripeSignatureHeader(headers: Readonly<Record<string, string>>): string | undefined {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "stripe-signature") return value;
  }
  return undefined;
}

function readSignedEvent(value: unknown): CallbackVerification {
  if (!isRecord(value) || typeof value.type !== "string") return { ok: false, reason: "malformed" };
  if (value.type !== "checkout.session.completed" && value.type !== "checkout.session.async_payment_succeeded") {
    return { ok: true, outcome: "ignored" };
  }
  if (!isRecord(value.data) || !isRecord(value.data.object)) return { ok: false, reason: "malformed" };
  const session = value.data.object;
  if (session.payment_status !== "paid") return { ok: true, outcome: "ignored" };
  const orderId = readTradeNo(session);
  const providerRef = readSessionId(session.id);
  if (orderId === null || providerRef === null) return { ok: false, reason: "malformed" };
  const currency = typeof session.currency === "string" ? session.currency.toLowerCase() : "";
  const amountTotal = session.amount_total;
  const amountMinor = twdDollars(currency, amountTotal);
  return { ok: true, outcome: "paid", orderId, providerRef, amountMinor };
}

function twdDollars(currency: string, amountTotal: unknown): number {
  if (currency !== "twd" || typeof amountTotal !== "number") return -1;
  if (!Number.isSafeInteger(amountTotal) || amountTotal < 100 || amountTotal % 100 !== 0) return -1;
  return amountTotal / 100;
}

function readTradeNo(session: Record<string, unknown>): string | null {
  const metadata = isRecord(session.metadata) ? session.metadata : null;
  const metaTrade = metadata !== null && typeof metadata.merchantTradeNo === "string" ? metadata.merchantTradeNo : "";
  const client = typeof session.client_reference_id === "string" ? session.client_reference_id : "";
  const donationId = metadata !== null && typeof metadata.donationId === "string" ? metadata.donationId : "";
  const ids = [metaTrade, client, donationId].filter((item) => item !== "");
  if (ids.length === 0) return null;
  const chosen = ids[0];
  if (chosen === undefined || ids.some((item) => item !== chosen)) return null;
  return TRADE_NO.test(chosen) ? chosen : null;
}

function readSessionId(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 3 || value.length > 255) return null;
  if (/[\u0000-\u001F\u007F]/.test(value)) return null;
  return value;
}

function parseSignatureHeader(header: string): { timestampRaw: string; timestamp: number; v1: string[] } | null {
  let timestampRaw: string | null = null;
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t") {
      if (!/^\d{1,12}$/.test(value)) return null;
      timestampRaw = value;
    } else if (key === "v1" && /^[0-9a-f]+$/i.test(value)) {
      v1.push(value);
    }
  }
  if (timestampRaw === null || v1.length === 0) return null;
  const timestamp = Number(timestampRaw);
  if (!Number.isSafeInteger(timestamp)) return null;
  return { timestampRaw, timestamp, v1 };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
