import assert from "node:assert/strict";
import { test } from "node:test";
import { oauthPhaseLabel, TWITCH_STATUS_POLL_LIMIT, twitchStatusShouldPoll } from "./oauth-status.ts";

test("a linked twitch account is never labeled unlinked", () => {
  assert.equal(oauthPhaseLabel("unlinked"), "未連結");
  assert.equal(oauthPhaseLabel("connecting"), "連線中");
  assert.equal(oauthPhaseLabel("connected"), "已連結");
  assert.equal(oauthPhaseLabel("disabled"), "已連結（外掛未啟用）");
  assert.equal(oauthPhaseLabel("error"), "錯誤");
  assert.notEqual(oauthPhaseLabel("connecting"), oauthPhaseLabel("unlinked"));
  assert.notEqual(oauthPhaseLabel("disabled"), oauthPhaseLabel("unlinked"));
});

test("twitch status polls only while connecting, and only a few times", () => {
  assert.equal(twitchStatusShouldPoll("twitch", "connecting", 0), true);
  assert.equal(twitchStatusShouldPoll("twitch", "connecting", TWITCH_STATUS_POLL_LIMIT - 1), true);
  assert.equal(twitchStatusShouldPoll("twitch", "connecting", TWITCH_STATUS_POLL_LIMIT), false);
  assert.equal(twitchStatusShouldPoll("twitch", "connected", 0), false);
  assert.equal(twitchStatusShouldPoll("twitch", "disabled", 0), false);
  assert.equal(twitchStatusShouldPoll("twitch", "unlinked", 0), false);
  assert.equal(twitchStatusShouldPoll("youtube", "connecting", 0), false);
});
