---
title: YouTube 直播聊天
description: 用 YouTube Data API v3 把直播聊天送進聊天疊層。
---

`official.youtube-chat` 是聊天來源。它只負責連到 YouTube，送出和 Twitch 相同的聊天事件。聊天疊層不用改。Super Chat、Super Sticker 與會員訊息會出現在聊天裡，並帶一個文字標記。它們不是贊助，不會寫入帳本，也不會計入目標。

設定在 `/plugins/official.chat-overlay/settings` 的 YouTube 區塊。自己的設定連結也會導到這一頁。

## Google Cloud

1. 打開 [Google Cloud Console](https://console.cloud.google.com/)，建立或選一個專案。
2. 啟用 **YouTube Data API v3**。
3. 設定 OAuth 同意畫面。測試階段可以維持在測試中，並把要連線的 Google 帳號加進測試使用者。範圍只要 `https://www.googleapis.com/auth/youtube.readonly`。
4. 建立憑證，類型選 **OAuth 用戶端 ID**，應用程式類型選 **網頁應用程式**。
5. 已授權的重新導向 URI 必須和設定頁顯示的那一行完全相同，例如正式環境的 `https://donate.example/api/oauth/youtube/callback`。本機開發會帶埠號，以頁面上的為準。按旁邊的複製。
6. 把用戶端 ID 與用戶端密鑰貼進 YouTube 區塊的「進階設定」。儲存後畫面只顯示已設定或未設定，明文不會再出現。

## 連結帳號

按「連結 YouTube 帳號」。瀏覽器會到 Google 同意畫面，再回到聊天設定。連上之後會顯示頻道名稱。「中斷連結」會撤銷權杖並刪掉伺服器上的複本。

重新整理權杖與存取權杖都用 `S4N_MASTER_KEY` 做 AES-256-GCM，附加驗證資料是 `s4n.provider-setting:oauth.youtube:bundle`。用戶端 ID 與密鑰仍是這個外掛的加密欄位。它們不會送到瀏覽器，也不會寫進 OBS 網址或事件紀錄。

狀態有五種：未連結、等待直播、讀取中、用量已達上限、錯誤。

## 怎麼找到聊天室

沒有手動指定影片時，伺服器呼叫 `liveBroadcasts.list`，參數是 `mine=true` 與 `broadcastStatus=active`，讀 `snippet.liveChatId`。沒有直播時，依「未開台時的檢查間隔」重查，可設 2 到 5 分鐘，預設 3 分鐘。

「手動指定影片」可以填 11 碼影片 ID，或 `youtube.com/watch`、`youtu.be`、`/live/` 網址。有填的時候改查 `videos.list` 的 `liveStreamingDetails.activeLiveChatId`。

開台之後會先試 `liveChatMessages.streamList`（一條長連線）。這條串流若不可用，就改用 `liveChatMessages.list`，並遵守回應裡的 `pollingIntervalMillis` 與 `nextPageToken`，不會比 YouTube 要求的更頻繁。

## 配額

YouTube Data API 的預設每日配額是 **10,000** 單位，太平洋時間午夜重置。

| 呼叫 | 單位 |
| --- | --- |
| `liveBroadcasts.list` | 1 |
| `videos.list` | 1 |
| `liveChatMessages.list` | 5 |

未開台時每幾分鐘才查一次，是為了少花單位。開台後若每 5 秒列一次訊息，一小時大約 3,600 單位（每分鐘 12 次 × 5）。直播拉長就可能用完當日配額。`streamList` 是為了少做重複的 list；串流中斷才回到 list。

遇到 `quotaExceeded` 或 `rateLimitExceeded` 會拉長等待，設定頁顯示「用量已達上限」，不會立刻重試。要提高上限，到 Google Cloud 的 YouTube Data API 配額頁申請。

角色會對應成徽章：擁有者、管理員、會員、已驗證。事件沒有作者頭像欄位，疊層的徽章圖也只接受 Twitch 的 CDN，所以 YouTube 頭像不會畫出來。
