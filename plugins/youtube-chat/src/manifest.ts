import type { PluginManifest } from "s4n-donate-system-2.0-plugin-sdk";

export const YOUTUBE_CHAT_PLUGIN_ID = "official.youtube-chat";

export const manifest = {
  id: YOUTUBE_CHAT_PLUGIN_ID,
  name: "YouTube 聊天",
  version: "0.1.0",
  api: "0.1",
  description:
    "用 YouTube Data API v3 讀取目前直播的聊天室，轉成與平台無關的聊天事件。OAuth 用戶端機密會加密儲存，畫面只顯示已設定或未設定。Super Chat 只出現在聊天，不寫入贊助帳本。",
  kind: ["connector"],
  permissions: ["events.emit", "dashboard.settings", "secrets", "network"],
  entry: {
    worker: "./src/index.ts",
  },
  settingsSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      video: {
        type: "string",
        title: "手動指定影片",
        description: "選填。貼上影片 ID 或網址後，改查這場直播，不再自動找目前的直播。留空則自動偵測。",
        maxLength: 200,
        default: "",
      },
      idlePollMinutes: {
        type: "integer",
        title: "未開台時的檢查間隔（分鐘）",
        description: "沒有直播時才用這個間隔重查，省下每日配額。開台之後改依 YouTube 回傳的等待時間。",
        minimum: 2,
        maximum: 5,
        default: 3,
      },
      clientId: {
        type: "string",
        title: "Google OAuth 用戶端 ID",
        description: "網頁應用程式的用戶端 ID。會加密儲存，畫面只顯示已設定或未設定。",
        "x-s4n-secret": true,
      },
      clientSecret: {
        type: "string",
        title: "Google OAuth 用戶端密鑰",
        description: "會加密儲存，畫面只顯示已設定或未設定，不會送到瀏覽器或 OBS 網址。",
        "x-s4n-secret": true,
      },
    },
  },
} as const satisfies PluginManifest;
