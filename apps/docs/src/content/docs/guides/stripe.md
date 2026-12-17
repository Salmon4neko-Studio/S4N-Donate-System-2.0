---
title: Stripe
description: 用 Stripe Checkout 收新台幣贊助。Secret Key 與 Webhook 存在金流設定，畫面只顯示已設定或未設定。
---

Stripe 是另一家官方付款方式，外掛 id 是 `official.stripe-checkout`，已在簽過名的官方索引裡。跟綠界、歐付寶一樣，觀眾先在贊助頁建立訂單。不同的是，結帳由伺服器建立：核心用 Secret Key 呼叫 Checkout Sessions，瀏覽器再前往 Stripe 回傳的結帳網址。不需要 Publishable Key，Secret Key 也不會進瀏覽器。入帳只靠 Webhook，不靠觀眾回到謝謝頁。

設定在「金流設定」（`/plugins/payments`）的 Stripe 區塊。不需要額外的環境變數。

## 自訂網域

在 Stripe 後台啟用 Custom Domains 之後，Checkout Session 的 `url` 可能是 `https://<自訂網域>/c/pay/cs_...`，不一定是 `checkout.stripe.com`。核心兩者都接受：預設主機，或任何符合條件的 HTTPS 自訂網域，而且路徑要以 `/c/pay/` 開頭。贊助頁會直接前往這個網址，不會改成表單 POST。S4N 不用另外填網域。

`http://`、網址裡帶帳號密碼、`localhost`、沒有點的主機名，以及 IPv4／IPv6 位址，都會被拒絕。這種訂單會標成失敗，不會把觀眾帶去那個網址。

## 要填的欄位

啟用「Stripe 線上付款」之後才會出現進階設定。兩個欄位都會加密，附加驗證資料是 `s4n.provider-setting:stripe:secretKey` 與 `s4n.provider-setting:stripe:webhookSecret`。畫面只顯示「已設定」或「未設定」，不會再顯示金鑰內容。

| 欄位 | 說明 |
| --- | --- |
| Secret Key | 呼叫 Checkout API 的金鑰。建議用權限收斂的限制金鑰（`rk_`），只給建立 Checkout Session 需要的權限，不要用全權限金鑰 |
| Webhook Signing Secret | Stripe 端點的簽章密鑰，通常以 `whsec_` 開頭 |

測試模式與正式模式是兩組不同的金鑰。`sk_test_` 只能搭配測試模式的 Webhook 密鑰；正式收款換成 `sk_live_`（或正式的限制金鑰）與正式端點的簽章密鑰。系統沒有另外的「測試站 / 正式站」開關。

## Webhook

頁面上的網址是唯讀的，可以複製：

```text
{S4N_PUBLIC_BASE_URL}/api/payments/stripe/webhook
```

例如公開網址是 `https://donate.example` 時，端點是 `https://donate.example/api/payments/stripe/webhook`。

到 Stripe 後台新增 Webhook 端點，貼上這個網址，事件勾選 `checkout.session.completed`。如果有延遲入帳的付款方式，再勾選 `checkout.session.async_payment_succeeded`。測試模式與正式模式要各建一個端點，簽章密鑰不能混用。

核心先讀原始請求本文，再用 Webhook Signing Secret 做 HMAC-SHA256，常數時間比對 `Stripe-Signature`。時間戳超過 5 分鐘會拒絕，避免重放。簽章不符回 400，訂單不改。

`payment_status` 是 `paid` 時才入帳。核心用 `metadata.merchantTradeNo`（或 `client_reference_id`）找到待付款訂單，並核對幣別是 `twd`、`amount_total` 等於訂單金額乘以 100。通過之後才把訂單改成已付款，並送出 `s4n.donation.succeeded`。提醒、目標、跑馬燈與聊天疊層因此跟綠界、歐付寶同一條路。同一筆再送來一次只回已處理，不會再送一次事件。金額或幣別不符會拒絕，訂單維持原狀。其他事件類型回 `{ "received": true }`，不改帳本。

## 新台幣

Stripe 把 `twd` 當成兩位小數的幣別。帳本的 `amountMinor` 是整數新台幣，不是分。送到 Checkout 時 `unit_amount` 用 Stripe 的最小單位，也就是金額乘以 100。例如 NT$100 會送 `10000`。Webhook 也用同一個規則核對 `amount_total`。

結帳成功後 Stripe 把觀眾帶回 `{S4N_DASHBOARD_ORIGIN}/donate/result?tradeNo=訂單編號`。取消則回到贊助頁。謝謝頁只查帳本狀態；沒有收到 Webhook 之前，畫面會停在待付款。

## 自訂顯示名稱

Stripe 跟其他付款方式一樣，可以在金流設定填自訂顯示名稱。這是選填的純文字，前後空白會拿掉，最多 40 字。留空時贊助頁顯示「Stripe 線上付款」。規則見 [綠界與歐付寶](/guides/payments/) 的「自訂顯示名稱」。
