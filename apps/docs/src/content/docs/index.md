---
title: S4N DONATE SYSTEM 2.0
description: 模組化贊助平台。綠界、歐付寶與 Stripe 可以開單。
---

這份文件描述 **S4N DONATE SYSTEM 2.0**：營運者登入、外掛管理、疊層事件，以及綠界、歐付寶與 Stripe。簽過名的官方索引一共 16 個，含 YouTube 聊天、Twitch 訂閱提醒與 `official.stripe-checkout`。

:::note
English. These docs are written in Traditional Chinese. A short English summary is at the bottom of the repository README.
:::

優先順序是安全、美感，然後才是開發容易。核心擁有帳本、付款介面、事件、疊層、外掛密鑰與權限。功能以外掛的形式掛上來。

## 現在可以用的

- 第一位營運者的初次設定、登入、登出與伺服器端工作階段
- 外掛市集：簽過名的官方索引、權限確認、安裝與更新。見 [外掛市集](/guides/marketplace/)
- 外掛頁負責啟用、更新與移除。各項設定在自己的頁面，金流金鑰在「金流設定」，見 [登入、外掛與疊層](/guides/operator/)
- 測試贊助：送到疊層，不寫入帳本
- 帳本：待付款、待繳費、已付款、已過期、待人工處理、失敗，可依狀態篩選
- 贊助頁：綠界與歐付寶的信用卡、ATM 虛擬帳號、超商代碼、超商條碼，以及 [Stripe Checkout](/guides/stripe/)。金流設定裡每種方式可以自訂顯示名稱，最多 40 字。橫幅、主題色、介紹、最低金額與選填的網站名稱見 [贊助頁客製化](/guides/donate-page/)
- 贊助提醒：一條 OBS 網址上的共用畫布。範本、顏色、動畫與提示音在外掛設定。畫布上可以暫時在 OBS 顯示每個區塊的位置，見 [登入、外掛與疊層](/guides/operator/)
- 目標進度：依帳本已付款計算，經 WebSocket 推到同一張畫布
- 跑馬燈：純文字，可接最近的贊助，跟其他疊層共用畫布
- Twitch 聊天疊層：跟贊助提醒放在同一條網址、同一張畫布。伺服器以匿名身分讀取聊天室
- YouTube 直播聊天：同一張聊天疊層，OAuth 權杖加密儲存。見 [YouTube 直播聊天](/guides/youtube-chat/)
- Twitch 訂閱與小奇點：EventSub 提醒，不寫入帳本。見 [Twitch 訂閱與小奇點](/guides/twitch-alerts/)
- 型別化事件，含 `s4n.donation.test` 與付款成功、失敗。事件寫在 PostgreSQL，斷線可以依序號補上
- 以 `S4N_MASTER_KEY` 做 AES-256-GCM，畫面只顯示已設定或未設定
- 付款回呼 `/api/payments/:pluginId/callback`。Stripe 是 `POST /api/payments/stripe/webhook`。外掛只驗證，核心才寫帳

## 還沒有的

- 多個 API 實例共用的登入限流（事件紀錄已經在 PostgreSQL，見 [事件紀錄](/guides/events/)）

下一步請看 [本機開發](/guides/local-dev/)，登入與 OBS 見 [登入、外掛與疊層](/guides/operator/)，事件怎麼留下來見 [事件紀錄](/guides/events/)，金流見 [綠界與歐付寶](/guides/payments/) 與 [Stripe](/guides/stripe/)。放到伺服器見 [正式環境](/guides/production/)、[Coolify](/guides/coolify/) 與 [CI 與映像](/guides/ci/)。
