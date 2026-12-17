export const PAYMENT_CREDENTIAL_FIELDS = ["merchantId", "hashKey", "hashIv"] as const;
export const STRIPE_CREDENTIAL_FIELDS = ["secretKey", "webhookSecret"] as const;

export type PaymentCredentialField = (typeof PAYMENT_CREDENTIAL_FIELDS)[number];
export type StripeCredentialField = (typeof STRIPE_CREDENTIAL_FIELDS)[number];

export type PaymentProviderId = "ecpay" | "opay" | "stripe";

export const STRIPE_PLUGIN_ID = "official.stripe-checkout";
export const STRIPE_WEBHOOK_PATH = "/api/payments/stripe/webhook";

export interface PaymentMethodRef {
  id: string;
  /** Short label used on the 金流設定 page. */
  label: string;
}

export interface PaymentProviderRef {
  id: PaymentProviderId;
  name: string;
  /** Preferred source when several method plugins already have keys. */
  primaryPluginId: string;
  methods: readonly PaymentMethodRef[];
  /** ECPay and O'Pay copy old per-plugin keys. Stripe is stored only on the provider row. */
  migrateFromPlugins: boolean;
  requiresEnvironment: boolean;
  credentialFields: readonly string[];
}

export const PAYMENT_PROVIDERS: readonly PaymentProviderRef[] = [
  {
    id: "ecpay",
    name: "綠界 ECPay",
    primaryPluginId: "official.ecpay",
    migrateFromPlugins: true,
    requiresEnvironment: true,
    credentialFields: PAYMENT_CREDENTIAL_FIELDS,
    methods: [
      { id: "official.ecpay", label: "信用卡" },
      { id: "official.ecpay-atm", label: "ATM" },
      { id: "official.ecpay-cvs", label: "超商代碼" },
      { id: "official.ecpay-barcode", label: "超商條碼" },
    ],
  },
  {
    id: "opay",
    name: "歐付寶 OPay",
    primaryPluginId: "official.opay",
    migrateFromPlugins: true,
    requiresEnvironment: true,
    credentialFields: PAYMENT_CREDENTIAL_FIELDS,
    methods: [
      { id: "official.opay", label: "信用卡" },
      { id: "official.opay-atm", label: "ATM" },
      { id: "official.opay-cvs", label: "超商代碼" },
      { id: "official.opay-barcode", label: "超商條碼" },
    ],
  },
  {
    id: "stripe",
    name: "Stripe",
    primaryPluginId: STRIPE_PLUGIN_ID,
    migrateFromPlugins: false,
    requiresEnvironment: false,
    credentialFields: STRIPE_CREDENTIAL_FIELDS,
    methods: [{ id: STRIPE_PLUGIN_ID, label: "Stripe 線上付款" }],
  },
];

const BY_PLUGIN = new Map<string, PaymentProviderId>();
for (const provider of PAYMENT_PROVIDERS) {
  for (const method of provider.methods) BY_PLUGIN.set(method.id, provider.id);
}

export function paymentProviderId(pluginId: string): PaymentProviderId | null {
  return BY_PLUGIN.get(pluginId) ?? null;
}

export function paymentProviderRef(providerId: string): PaymentProviderRef | undefined {
  return PAYMENT_PROVIDERS.find((provider) => provider.id === providerId);
}

export function isPaymentEnvironment(value: unknown): value is "stage" | "production" {
  return value === "stage" || value === "production";
}
