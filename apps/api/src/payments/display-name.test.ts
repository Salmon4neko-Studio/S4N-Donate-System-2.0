import assert from "node:assert/strict";
import { test } from "node:test";
import type { Hono } from "hono";
import type { SessionEnv } from "../auth/session.js";
import { createTestApp, setupOperator, TEST_ORIGIN } from "../test/fixture.js";

const STAGE = {
  merchantId: "2000132",
  hashKey: "5294y06JbISpM5x9",
  hashIv: "v77hoKGq4kWxNNIS",
};

async function enable(app: Hono<SessionEnv>, cookie: string, pluginId: string): Promise<void> {
  const enabled = await app.request(`/api/plugins/${pluginId}/enabled`, {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, cookie, "content-type": "application/json" },
    body: JSON.stringify({ enabled: true }),
  });
  assert.equal(enabled.status, 200);
}

async function putProvider(
  app: Hono<SessionEnv>,
  cookie: string,
  providerId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  return app.request(`/api/payment-providers/${providerId}`, {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("custom display names save, clear, reject overlong text, and show on donate options", async () => {
  const { app } = createTestApp();
  const cookie = await setupOperator(app);
  await enable(app, cookie, "official.ecpay");
  await enable(app, cookie, "official.stripe-checkout");

  const named = await putProvider(app, cookie, "ecpay", {
    ...STAGE,
    environment: "stage",
    displayNames: { "official.ecpay": "  夜雨信用卡  " },
  });
  assert.equal(named.status, 200);
  const namedText = JSON.stringify(await named.json());
  assert.equal(namedText.includes(STAGE.hashKey), false);
  assert.equal(namedText.includes(STAGE.hashIv), false);
  assert.equal(namedText.includes(STAGE.merchantId), false);

  const stripe = await putProvider(app, cookie, "stripe", {
    secretKey: "sk_test_example",
    webhookSecret: "whsec_example",
    displayNames: { "official.stripe-checkout": "夜雨的卡" },
  });
  assert.equal(stripe.status, 200);
  assert.equal(JSON.stringify(await stripe.json()).includes("sk_test_example"), false);

  const options = await app.request("/api/donate/options");
  const listed = (await options.json()) as { methods: Array<{ id: string; name: string }> };
  assert.equal(listed.methods.find((method) => method.id === "official.ecpay")?.name, "夜雨信用卡");
  assert.equal(listed.methods.find((method) => method.id === "official.stripe-checkout")?.name, "夜雨的卡");

  const providers = await app.request("/api/payment-providers", { headers: { cookie } });
  const page = (await providers.json()) as {
    providers: Array<{
      id: string;
      webhookUrl: string | null;
      requiresEnvironment: boolean;
      credentials: Record<string, boolean>;
      methods: Array<{ id: string; defaultName: string; displayName: string }>;
    }>;
  };
  const pageText = JSON.stringify(page);
  assert.equal(pageText.includes(STAGE.hashKey), false);
  assert.equal(pageText.includes("sk_test_example"), false);
  assert.equal(pageText.includes("whsec_example"), false);
  const ecpay = page.providers.find((provider) => provider.id === "ecpay");
  const stripeProvider = page.providers.find((provider) => provider.id === "stripe");
  assert.equal(ecpay?.methods.find((method) => method.id === "official.ecpay")?.defaultName, "綠界信用卡");
  assert.equal(ecpay?.methods.find((method) => method.id === "official.ecpay")?.displayName, "夜雨信用卡");
  assert.equal(ecpay?.webhookUrl, null);
  assert.equal(ecpay?.requiresEnvironment, true);
  assert.equal(stripeProvider?.webhookUrl, "https://donate.example/api/payments/stripe/webhook");
  assert.equal(stripeProvider?.requiresEnvironment, false);
  assert.equal(stripeProvider?.credentials.secretKey, true);
  assert.equal(stripeProvider?.credentials.webhookSecret, true);
  assert.equal(stripeProvider?.methods[0]?.defaultName, "Stripe 線上付款");
  assert.equal(stripeProvider?.methods[0]?.displayName, "夜雨的卡");

  const forty = "名".repeat(40);
  const max = await putProvider(app, cookie, "ecpay", { displayNames: { "official.ecpay": forty } });
  assert.equal(max.status, 200);
  const tooLong = await putProvider(app, cookie, "ecpay", { displayNames: { "official.ecpay": `${forty}名` } });
  assert.equal(tooLong.status, 422);
  const newline = await putProvider(app, cookie, "ecpay", { displayNames: { "official.ecpay": "第一行\n第二行" } });
  assert.equal(newline.status, 422);
  const hidden = await putProvider(app, cookie, "ecpay", { displayNames: { "official.ecpay": "有人\u202E藏了字" } });
  assert.equal(hidden.status, 422);
  const foreign = await putProvider(app, cookie, "ecpay", { displayNames: { "official.opay": "不該寫到歐付寶" } });
  assert.equal(foreign.status, 422);

  const still = await app.request("/api/donate/options");
  const stillListed = (await still.json()) as { methods: Array<{ id: string; name: string }> };
  assert.equal(stillListed.methods.find((method) => method.id === "official.ecpay")?.name, forty);

  const cleared = await putProvider(app, cookie, "ecpay", { displayNames: { "official.ecpay": "   " } });
  assert.equal(cleared.status, 200);
  const fallback = await app.request("/api/donate/options");
  const fallbackListed = (await fallback.json()) as { methods: Array<{ id: string; name: string }> };
  assert.equal(fallbackListed.methods.find((method) => method.id === "official.ecpay")?.name, "綠界信用卡");

  const kept = await putProvider(app, cookie, "ecpay", { displayNames: { "official.ecpay": "保留名稱" } });
  assert.equal(kept.status, 200);
  const settings = await app.request("/api/plugins/official.ecpay/settings", {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, cookie, "content-type": "application/json" },
    body: JSON.stringify({ values: { environment: "production" } }),
  });
  assert.equal(settings.status, 200);
  const afterSettings = await app.request("/api/donate/options");
  const afterListed = (await afterSettings.json()) as { methods: Array<{ id: string; name: string }> };
  assert.equal(afterListed.methods.find((method) => method.id === "official.ecpay")?.name, "保留名稱");
  assert.equal(afterListed.methods.find((method) => method.id === "official.stripe-checkout")?.name, "夜雨的卡");
});
