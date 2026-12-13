import type { PluginManifest } from "s4n-donate-system-2.0-plugin-sdk";

export const TWITCH_CHAT_PLUGIN_ID = "official.twitch-chat";

export const manifest = {
  id: TWITCH_CHAT_PLUGIN_ID,
  name: "Twitch 聊天",
  version: "0.2.0",
  api: "0.1",
  description:
    "以匿名 justinfan 讀取 Twitch 聊天室，轉成與平台無關的聊天事件。Client ID 與 Client Secret 存在 Twitch 廠商層，和訂閱提醒共用，畫面只顯示已設定或未設定，用來快取徽章，不會放進 OBS 網址。",
  kind: ["connector"],
  permissions: ["events.emit", "dashboard.settings", "secrets", "network"],
  entry: {
    worker: "./src/index.ts",
  },
  settingsSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      channel: {
        type: "string",
        title: "頻道名稱",
        description: "Twitch 登入名稱，不含 #。只含英數與底線，最長 25。沒有這欄就不會連線。",
      },
    },
  },
} as const satisfies PluginManifest;
