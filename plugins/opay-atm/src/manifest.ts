import type { PluginManifest } from "s4n-donate-system-2.0-plugin-sdk";

export const manifest = {
  "id": "official.opay-atm",
  "name": "歐付寶 ATM",
  "version": "0.1.0",
  "api": "0.1",
  "description": "官方歐付寶 ATM 虛擬帳號。取號後待繳費，付款通知才入帳。商店代號與金鑰會加密儲存，畫面只顯示已設定或未設定。",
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
      "merchantId",
      "hashKey",
      "hashIv",
      "environment"
    ],
    "properties": {
      "merchantId": {
        "type": "string",
        "title": "商店代號 MerchantID",
        "description": "歐付寶商店代號。會加密儲存，畫面只顯示已設定或未設定。",
        "x-s4n-secret": true
      },
      "hashKey": {
        "type": "string",
        "title": "HashKey",
        "description": "歐付寶 HashKey。會加密儲存，畫面只顯示已設定或未設定。",
        "x-s4n-secret": true
      },
      "hashIv": {
        "type": "string",
        "title": "HashIV",
        "description": "歐付寶 HashIV。會加密儲存，畫面只顯示已設定或未設定。",
        "x-s4n-secret": true
      },
      "environment": {
        "type": "string",
        "title": "環境",
        "description": "測試站連到歐付寶沙盒，不會正式請款。正式站才會收款。",
        "enum": [
          "stage",
          "production"
        ]
      }
    }
  }
} as const satisfies PluginManifest;
