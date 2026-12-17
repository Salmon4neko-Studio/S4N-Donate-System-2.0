---
title: 範例外掛
description: 一份社群疊層清單，以及官方綠界清單的加密欄位。
---

可編譯、可測試的社群範例是 `plugins/example-thanks`（`s4n-donate-system-2.0-plugin-example-thanks`）。它只有疊層與儀表板設定，沒有密鑰，也沒有付款，而且沒有放進官方目錄。做法見 [外掛開發](/guides/plugin-dev/)。清單如下。

```json
{
  "id": "community.thanks",
  "name": "感謝小卡",
  "version": "0.1.0",
  "api": "0.1",
  "description": "示範用的社群疊層。訂閱贊助事件，並用事件 id 排除重複。沒有進官方目錄。",
  "kind": ["overlay", "dashboard"],
  "permissions": ["events.subscribe", "overlay.slot", "dashboard.settings"],
  "entry": {
    "overlay": "./src/overlay.ts",
    "dashboard": "./src/overlay.ts"
  },
  "settingsSchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "durationMs": {
        "type": "integer",
        "title": "顯示時間（毫秒）",
        "minimum": 1000,
        "default": 8000
      }
    }
  }
}
```

若它請求 `secrets`、`network` 或 `payments.provider`，核心的允許清單會拒絕。把 id 改成 `official.something` 也不會自動變成官方外掛。

## 官方付款外掛

綠界與歐付寶的每種付款方式各是一份清單：信用卡、ATM、超商代碼、超商條碼。工人組出結帳表單，並驗證付款通知、取號通知與查單結果的 CheckMacValue。表單會送到廠商，查單也會打廠商的 API，但工人碰不到帳本。核心先建立待付款訂單；簽章、商店代號、付款方式與金額都通過之後，才由核心寫帳。取號成功只把訂單改成待繳費。商店代號、HashKey、HashIV 與環境存在廠商層（`ecpay`、`opay`），不在每個付款外掛各存一份。金鑰會加密儲存，畫面只顯示已設定或未設定。`environment` 是 `stage` 或 `production`。

```json
{
  "id": "official.ecpay",
  "name": "綠界信用卡",
  "version": "0.2.0",
  "api": "0.1",
  "kind": ["payment"],
  "permissions": ["payments.provider", "secrets", "network"],
  "entry": { "worker": "./src/index.ts" },
  "settingsSchema": {
    "type": "object",
    "additionalProperties": false,
    "required": ["merchantId", "hashKey", "hashIv", "environment"],
    "properties": {
      "merchantId": { "type": "string", "title": "商店代號 MerchantID", "x-s4n-secret": true },
      "hashKey": { "type": "string", "title": "HashKey", "x-s4n-secret": true },
      "hashIv": { "type": "string", "title": "HashIV", "x-s4n-secret": true },
      "environment": { "type": "string", "title": "環境", "enum": ["stage", "production"] }
    }
  }
}
```

歐付寶信用卡的欄位相同，id 是 `official.opay`。ATM 與超商代碼的 id 是 `official.ecpay-atm`、`official.ecpay-cvs`、`official.opay-atm`、`official.opay-cvs`。綠界超商條碼是 `official.ecpay-barcode`。歐付寶超商條碼的 id 是 `official.opay-barcode`，已由核心載入，也在簽過名的 `official.json` 裡。金鑰在金流設定跟其他歐付寶方式共用。`official.stripe-checkout` 也在簽過名的索引裡，版本 `0.1.0`。它不使用上面的商店代號與 CheckMacValue，改由伺服器建立 Checkout Session，只要 Secret Key 與 Webhook Signing Secret，不需要 Publishable Key。已註冊的綠界、歐付寶付款外掛版本：信用卡 `0.2.0`，其餘 `0.1.0`。贊助提醒版本 `0.3.0`，沒有加密欄位，可調範本、顏色、動畫與提示音，並在共用畫布上占一個版位。聊天疊層版本 `0.2.0`，同樣占一個版位。目標版本 `0.1.1`、跑馬燈版本 `0.1.0`，都有 `overlaySlot`。目標只計算已入帳。Twitch 聊天版本 `0.2.0`。YouTube 聊天版本 `0.1.0`，用戶端 ID 與密鑰是這個外掛的加密欄位。Twitch 訂閱提醒版本 `0.1.0`，有 `overlaySlot`，不寫入帳本。Client ID 與 Client Secret 存在 Twitch 廠商層，聊天徽章與訂閱提醒共用。語音外掛已從官方索引移除。官方外掛一共 16 個。
