---
title: Twitch 訂閱與小奇點
description: 用 EventSub 在疊層顯示訂閱、續訂、贈訂與小奇點。
---

`official.twitch-alerts` 用 Twitch EventSub WebSocket（`wss://eventsub.wss.twitch.tv/ws`）聽 `channel.subscribe`、`channel.subscription.message`、`channel.subscription.gift` 與 `channel.cheer`。歡迎、keepalive 逾時、重新連線與撤銷都會處理。贈訂附帶的個別訂閱（`is_gift`）不會再跳一次，避免洗版。

這些提醒不是贊助。它們不寫入帳本，也不推進目標。測試通知只送到疊層。

設定頁是 `/plugins/official.twitch-alerts/settings`。每種事件可以開關、改範本。範本可用 `{name}`、`{months}`、`{tier}`、`{count}`、`{bits}`、`{message}`。沒有寫過的 `{變數}` 會原樣留下，結果是純文字。另外可以設最少小奇點、顯示時間、顏色與提示音。提示音沿用贊助提醒的上傳方式：核對檔頭的 mp3、ogg 或 wav，存在音效目錄。系統若設定減少動態，進場與退場都不會播放。提醒會排隊，不會疊在同一張卡片上。

設定頁右側有即時預覽，版面跟贊助提醒的預覽相同。改範本、顏色、顯示時間或開關時，預覽立刻跟著變，不必先儲存。可以在新訂閱、續訂、贈訂、小奇點之間切換，看那一則的標題、內文與進場。系統若設定減少動態，預覽也不會播放動畫。頁面裡的測試按鈕仍會把通知送到 OBS 疊層。

疊層頁（`/overlay`）的畫布設定下方，和測試贊助、測試聊天放在一起，也有這四個測試按鈕。外掛沒有放在畫布上時，送出成功仍會說明目前看不到。這些測試不寫入帳本，也不推進目標。

在疊層畫布上，它是自己的一塊，可以拖曳、調整大小，跟贊助提醒分開。

## Twitch 開發者主控台

1. 打開 [Twitch 開發者主控台](https://dev.twitch.tv/console/apps)，建立應用程式。
2. OAuth 重新導向網址必須和設定頁「進階設定」顯示的那一行完全相同，例如 `https://donate.example/api/oauth/twitch/callback`。本機開發會帶埠號，以頁面上的為準。按複製。
3. 分類可以選 Application Integration。這個應用程式的 Client ID 與 Client Secret 存一次，在 Twitch 廠商層。聊天來源的徽章與這份訂閱提醒讀的是同一組。舊版若把這兩欄存在聊天外掛裡，啟動時會解密舊的附加驗證資料、改用廠商層的附加驗證資料再加密。舊列會留著。兩邊的欄位改的是同一筆。畫面只顯示已設定或未設定。
4. 按「連結 Twitch 帳號」。授權範圍是 `channel:read:subscriptions` 與 `bits:read`。伺服器保存重新整理權杖，存取權杖過期時自己換新，並大約每小時向 Twitch 驗證一次。「中斷連結」會撤銷並刪掉權杖。

權杖用 `S4N_MASTER_KEY` 做 AES-256-GCM，附加驗證資料是 `s4n.provider-setting:oauth.twitch:bundle`，不會送到瀏覽器，也不會出現在 OBS 網址。Client ID 與 Client Secret 的附加驗證資料是 `s4n.provider-setting:twitch:<fieldKey>`。

沒有 Client ID 時，聊天仍可用匿名的 `justinfan` 讀取。訂閱與小奇點一定要連結帳號，因為 EventSub 需要使用者權杖。

連結成功後，狀態不會停在「未連結」。EventSub 還在訂閱時顯示「連線中」，訂閱完成顯示「已連結」，並帶頻道名稱。外掛沒有啟用時，帳號仍算已連結，狀態是「已連結（外掛未啟用）」。連線中的時候，頁面會自己再問幾次狀態，不必手動重新整理。連結或中斷連結之後，訂閱提醒會立刻開始或停下，不必等下一輪檢查，也不必重開 API。
