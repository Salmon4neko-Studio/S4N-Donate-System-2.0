import assert from "node:assert/strict";
import { test } from "node:test";
import {
  draftsToTwitchSettings,
  formatTwitchHold,
  twitchAlertSentMessage,
  twitchAlertTestErrorMessage,
  twitchPreviewAlert,
  twitchPreviewHold,
  twitchPreviewKind,
  twitchPreviewLead,
  twitchPreviewPaused,
} from "./twitch-alert-preview.ts";

test("twitch preview drafts become booleans and integers", () => {
  const settings = draftsToTwitchSettings({
    subscribeEnabled: "false",
    resubEnabled: "true",
    giftEnabled: "no",
    cheerEnabled: "false",
    durationMs: "4500",
    minBits: "20",
    volume: "0",
    subscribeTemplate: "{name} 訂閱了 {tier}",
    titleColor: "#112233",
    enterAnimation: "bounce",
  });
  assert.equal(settings.subscribeEnabled, false);
  assert.equal(settings.resubEnabled, true);
  assert.equal("giftEnabled" in settings, false);
  assert.equal(settings.cheerEnabled, false);
  assert.equal(settings.durationMs, 4500);
  assert.equal(settings.minBits, 20);
  assert.equal(settings.volume, 0);
  assert.equal(settings.subscribeTemplate, "{name} 訂閱了 {tier}");
  assert.equal(settings.titleColor, "#112233");
  assert.equal(settings.enterAnimation, "bounce");
});

test("blank and fractional integers are omitted so the overlay default applies", () => {
  const settings = draftsToTwitchSettings({ durationMs: "", minBits: "1.5", volume: "80" });
  assert.equal("durationMs" in settings, false);
  assert.equal("minBits" in settings, false);
  assert.equal(settings.volume, 80);
});

test("preview samples cover every template token", () => {
  const subscribe = twitchPreviewAlert("subscribe");
  assert.equal(subscribe.name, "小滿");
  assert.equal(subscribe.tier, "1000");
  assert.equal(subscribe.months, null);
  assert.equal(subscribe.message, "");
  const resub = twitchPreviewAlert("resub");
  assert.equal(resub.months, 6);
  assert.equal(resub.tier, "2000");
  assert.equal(resub.message, "謝謝你的實況");
  const gift = twitchPreviewAlert("gift");
  assert.equal(gift.count, 5);
  assert.equal(gift.tier, "1000");
  const cheer = twitchPreviewAlert("cheer");
  assert.equal(cheer.bits, 100);
  assert.equal(cheer.tier, "");
  assert.equal(cheer.message, "謝謝你的實況");
  assert.equal(twitchPreviewKind("subscribe").label, "新訂閱");
  assert.equal(twitchPreviewKind("subscribe").kicker, "訂閱");
  assert.equal(twitchPreviewKind("cheer").label, "小奇點");
});

test("preview copy follows the selected kind, duration, and toggle", () => {
  assert.equal(twitchPreviewLead("subscribe", 1).includes("小滿"), true);
  assert.equal(twitchPreviewLead("cheer", 50).includes("少於 50"), true);
  assert.equal(twitchPreviewPaused("新訂閱"), "新訂閱目前關閉。儲存後，疊層不會播放這一則。");
  assert.equal(formatTwitchHold(8000), "8 秒");
  assert.equal(formatTwitchHold(1500), "1500 毫秒");
  assert.equal(twitchPreviewHold(8000, "fade"), "停留 8 秒，然後淡化退場。");
  assert.equal(twitchPreviewHold(8000, "slide-left"), "停留 8 秒，然後向左滑動退場。");
});

test("overlay twitch tests explain whether the slot is on the canvas", () => {
  assert.equal(
    twitchAlertSentMessage("測試新訂閱", true),
    "已送出測試新訂閱。這筆不會進入帳本。提醒會出現在 Twitch 訂閱區塊裡。",
  );
  assert.equal(
    twitchAlertSentMessage("測試小奇點", false),
    "已送出測試小奇點。這筆不會進入帳本。Twitch 訂閱提醒目前沒有放在畫布上。",
  );
  const missing = Object.assign(new Error("api request failed"), { name: "ApiError", status: 409 });
  assert.equal(twitchAlertTestErrorMessage(missing), "Twitch 訂閱提醒沒有安裝。");
  assert.equal(twitchAlertTestErrorMessage(new Error("nope")), "測試通知沒有送出。");
});
