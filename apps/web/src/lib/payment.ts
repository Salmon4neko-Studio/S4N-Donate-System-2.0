export const PAYMENT_HOSTS = new Set([
  "payment-stage.ecpay.com.tw",
  "payment.ecpay.com.tw",
  "payment-stage.opay.tw",
  "payment.opay.tw",
]);

export const providerLabel: Record<string, string> = {
  "official.ecpay": "綠界信用卡",
  "official.ecpay-atm": "綠界 ATM",
  "official.ecpay-cvs": "綠界超商代碼",
  "official.ecpay-barcode": "綠界超商條碼",
  "official.opay": "歐付寶信用卡",
  "official.opay-atm": "歐付寶 ATM",
  "official.opay-cvs": "歐付寶超商代碼",
  "official.opay-barcode": "歐付寶超商條碼",
  "official.stripe-checkout": "Stripe 線上付款",
};

export function isStripeCheckout(action: string): boolean {
  try {
    const url = new URL(action);
    if (url.protocol !== "https:") return false;
    if (url.username !== "" || url.password !== "") return false;
    if (!isCheckoutHostname(url.hostname)) return false;
    if (url.hostname === "checkout.stripe.com") return true;
    return url.pathname.startsWith("/c/pay/");
  } catch {
    return false;
  }
}

/** Public DNS name: non-empty, at least one dot, and not an IPv4 or IPv6 literal. */
function isCheckoutHostname(hostname: string): boolean {
  if (hostname === "" || !hostname.includes(".")) return false;
  if (hostname.startsWith("[") || hostname.includes(":")) return false;
  const labels = hostname.split(".");
  if (labels.length !== 4) return true;
  const ipv4 = labels.every((label) => /^\d{1,3}$/.test(label) && Number(label) <= 255);
  return !ipv4;
}


const CHECKOUT_KEY = "s4n.checkout";

export interface CheckoutDraft {
  donationId: string;
  amountMinor: number;
  currency: string;
  providerId: string;
  action: string;
  fields: Record<string, string>;
}

export function isPaymentAction(action: string): boolean {
  try {
    const url = new URL(action);
    return url.protocol === "https:" && PAYMENT_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function saveCheckout(draft: CheckoutDraft): void {
  sessionStorage.setItem(CHECKOUT_KEY, JSON.stringify(draft));
}

export function readCheckout(): CheckoutDraft | null {
  const raw = sessionStorage.getItem(CHECKOUT_KEY);
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<CheckoutDraft>;
    if (typeof value.donationId !== "string" || typeof value.action !== "string") return null;
    if (typeof value.providerId !== "string" || typeof value.amountMinor !== "number") return null;
    if (typeof value.currency !== "string" || value.fields === undefined || typeof value.fields !== "object") return null;
    const fields: Record<string, string> = {};
    for (const [key, field] of Object.entries(value.fields)) {
      if (typeof field === "string") fields[key] = field;
    }
    return {
      donationId: value.donationId,
      amountMinor: value.amountMinor,
      currency: value.currency,
      providerId: value.providerId,
      action: value.action,
      fields,
    };
  } catch {
    return null;
  }
}
