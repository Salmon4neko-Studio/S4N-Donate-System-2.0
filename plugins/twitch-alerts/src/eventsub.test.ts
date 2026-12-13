import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_TWITCH_ALERT_APPEARANCE, renderTwitchAlertCopy } from "./template.js";
import {
  initialEventSubState,
  keepaliveExpired,
  mapTwitchEvent,
  reduceEventSub,
  type EventSubState,
} from "./eventsub.js";

const settings = { ...DEFAULT_TWITCH_ALERT_APPEARANCE, minBits: 50 };

function welcome(id = "session-1"): unknown {
  return {
    metadata: { message_type: "session_welcome" },
    payload: { session: { id, keepalive_timeout_seconds: 10, status: "connected" } },
  };
}

test("welcome, keepalive, reconnect, notification, and revocation update the session", () => {
  let state: EventSubState = initialEventSubState();
  const welcomed = reduceEventSub(state, welcome(), 1_000, settings);
  assert.equal(welcomed.action, "subscribe");
  assert.equal(welcomed.state.sessionId, "session-1");
  assert.equal(welcomed.state.status, "live");
  state = welcomed.state;

  const kept = reduceEventSub(state, { metadata: { message_type: "session_keepalive" }, payload: {} }, 5_000, settings);
  assert.equal(kept.action, "none");
  assert.equal(kept.state.lastMessageAt, 5_000);
  assert.equal(keepaliveExpired(kept.state, 5_000 + 11_000), false);
  assert.equal(keepaliveExpired(kept.state, 5_000 + 13_000), true);
  state = kept.state;

  const cheer = reduceEventSub(
    state,
    {
      metadata: { message_type: "notification", subscription_type: "channel.cheer" },
      payload: {
        subscription: { type: "channel.cheer" },
        event: { user_name: "小奇", message: "cheer100 嗨", bits: 100, is_anonymous: false },
      },
    },
    6_000,
    settings,
  );
  assert.equal(cheer.alerts.length, 1);
  assert.equal(cheer.alerts[0]?.kind, "cheer");
  assert.equal(cheer.alerts[0]?.bits, 100);
  assert.equal(cheer.alerts[0]?.test, false);
  state = cheer.state;

  const reconnect = reduceEventSub(
    state,
    {
      metadata: { message_type: "session_reconnect" },
      payload: { session: { id: "session-2", reconnect_url: "wss://eventsub.wss.twitch.tv/ws?reconnect=1" } },
    },
    7_000,
    settings,
  );
  assert.equal(reconnect.action, "reconnect");
  assert.equal(reconnect.state.status, "reconnect");
  const resumed = reduceEventSub(reconnect.state, welcome("session-2"), 8_000, settings);
  assert.equal(resumed.action, "none");
  assert.equal(resumed.state.status, "live");

  const revoked = reduceEventSub(
    resumed.state,
    { metadata: { message_type: "revocation" }, payload: { subscription: { status: "authorization_revoked" } } },
    9_000,
    settings,
  );
  assert.equal(revoked.action, "revoked");
  assert.equal(revoked.state.status, "revoked");
});

test("events map to alerts, gifted subs do not double, and small cheers are dropped", () => {
  const sub = mapTwitchEvent("channel.subscribe", { user_name: "新訂", tier: "1000", is_gift: false }, settings);
  assert.equal(sub?.kind, "subscribe");
  assert.equal(sub?.tier, "1000");
  assert.equal(mapTwitchEvent("channel.subscribe", { user_name: "獲贈", tier: "1000", is_gift: true }, settings), null);

  const resub = mapTwitchEvent(
    "channel.subscription.message",
    { user_name: "續訂者", tier: "2000", cumulative_months: 14, message: { text: "又一個月" } },
    settings,
  );
  assert.equal(resub?.kind, "resub");
  assert.equal(resub?.months, 14);
  assert.equal(resub?.message, "又一個月");

  const gift = mapTwitchEvent(
    "channel.subscription.gift",
    { user_name: "贈送者", tier: "1000", total: 5, is_anonymous: false },
    settings,
  );
  assert.equal(gift?.count, 5);
  const anon = mapTwitchEvent(
    "channel.subscription.gift",
    { is_anonymous: true, tier: "3000", total: 1 },
    settings,
  );
  assert.equal(anon?.name, "匿名");

  assert.equal(mapTwitchEvent("channel.cheer", { user_name: "少", bits: 10, message: "hi" }, settings), null);
  const cheer = mapTwitchEvent("channel.cheer", { user_name: "夠", bits: 50, message: "nice" }, settings);
  assert.equal(cheer?.bits, 50);

  const copy = renderTwitchAlertCopy(
    { kind: "resub", name: "續訂者", months: 14, tier: "2000", count: null, bits: null, message: "又一個月" },
    settings,
  );
  assert.equal(copy.title, "續訂者 續訂 14 個月");
  assert.equal(copy.body, "又一個月");
});
