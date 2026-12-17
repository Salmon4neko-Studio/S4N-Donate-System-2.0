import type { PluginManifest } from "s4n-donate-system-2.0-plugin-sdk";

export const manifest = {
  "id": "official.stripe-checkout",
  "name": "Stripe 線上付款",
  "version": "0.1.0",
  "api": "0.1",
  "description": "官方 Stripe Checkout。Secret Key 與 Webhook Signing Secret 會加密儲存，畫面只顯示已設定或未設定。",
  "kind": [
    "payment"
  ],
  "permissions": [
    "payments.provider",
    "secrets",
    "network"
  ],
  "entry": {
    "worker": "./src/index.ts"
  },
  "settingsSchema": {
    "type": "object",
    "additionalProperties": false,
    "required": [
      "secretKey",
      "webhookSecret"
    ],
    "properties": {
      "secretKey": {
        "type": "string",
        "title": "Secret Key",
        "description": "Stripe 秘密金鑰。會加密儲存，畫面只顯示已設定或未設定。",
        "x-s4n-secret": true
      },
      "webhookSecret": {
        "type": "string",
        "title": "Webhook Signing Secret",
        "description": "Stripe Webhook 簽章密鑰。會加密儲存，畫面只顯示已設定或未設定。",
        "x-s4n-secret": true
      }
    }
  }
} as const satisfies PluginManifest;
