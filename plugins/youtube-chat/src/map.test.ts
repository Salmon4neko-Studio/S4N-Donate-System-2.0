import assert from "node:assert/strict";
import { test } from "node:test";
import { mapLiveChatMessage } from "./map.js";

const CHANNEL = "UCabcdefghijklmnopqrstuv";

test("text messages keep emoji and map owner, moderator, member, and verified badges", () => {
  const action = mapLiveChatMessage(
    {
      id: "LCC.msg-1",
      snippet: {
        type: "textMessageEvent",
        publishedAt: "2026-06-01T00:00:00.000Z",
        textMessageDetails: { messageText: "你好 😀" },
      },
      authorDetails: {
        channelId: "UCviewer0000000000000001",
        displayName: "小光",
        isChatOwner: true,
        isChatModerator: true,
        isChatSponsor: true,
        isVerified: true,
      },
    },
    CHANNEL,
  );
  assert.equal(action.type, "message");
  if (action.type !== "message") return;
  assert.equal(action.payload.platform, "youtube");
  assert.equal(action.payload.channel, "ucabcdefghijklmnopqrstuv");
  assert.equal(action.payload.text, "你好 😀");
  assert.equal(action.payload.fragments[0]?.type, "text");
  assert.equal(action.payload.flags.isBroadcaster, true);
  assert.equal(action.payload.flags.isMod, true);
  assert.equal(action.payload.flags.isSubscriber, true);
  assert.deepEqual(
    action.payload.badges.map((badge) => badge.setId),
    ["broadcaster", "moderator", "subscriber", "verified"],
  );
  assert.equal("donation" in action.payload, false);
});

test("super chat and super sticker stay chat lines with a marker and no donation embed", () => {
  const superChat = mapLiveChatMessage(
    {
      id: "LCC.sc",
      snippet: {
        type: "superChatEvent",
        publishedAt: "2026-06-01T00:00:01.000Z",
        superChatDetails: { amountDisplayString: "NT$200", userComment: "加油" },
      },
      authorDetails: { channelId: "UCfan00000000000000000001", displayName: "粉絲" },
    },
    CHANNEL,
  );
  assert.equal(superChat.type, "message");
  if (superChat.type !== "message") return;
  assert.equal(superChat.payload.text, "加油");
  assert.equal(superChat.payload.badges.some((badge) => badge.setId === "superchat" && badge.title === "Super Chat NT$200"), true);
  assert.equal(superChat.payload.donation, undefined);

  const sticker = mapLiveChatMessage(
    {
      id: "LCC.ss",
      snippet: {
        type: "superStickerEvent",
        publishedAt: "2026-06-01T00:00:02.000Z",
        displayMessage: "",
        superStickerDetails: { amountDisplayString: "NT$50" },
      },
      authorDetails: { channelId: "UCfan00000000000000000002", displayName: "貼圖" },
    },
    CHANNEL,
  );
  assert.equal(sticker.type, "message");
  if (sticker.type !== "message") return;
  assert.equal(sticker.payload.text, "Super Sticker");
  assert.equal(sticker.payload.badges[0]?.title, "Super Sticker NT$50");
});

test("membership text is a chat message, and deletes and bans map to chat events", () => {
  const member = mapLiveChatMessage(
    {
      id: "LCC.member",
      snippet: { type: "newSponsorEvent", publishedAt: "2026-06-01T00:00:03.000Z", displayMessage: "加入會員" },
      authorDetails: { channelId: "UCfan00000000000000000003", displayName: "新會員" },
    },
    CHANNEL,
  );
  assert.equal(member.type, "message");
  if (member.type === "message") {
    assert.equal(member.payload.badges.some((badge) => badge.setId === "member"), true);
    assert.equal(member.payload.donation, undefined);
  }

  const deleted = mapLiveChatMessage(
    { snippet: { type: "messageDeletedEvent", messageDeletedDetails: { deletedMessageId: "LCC.msg-1" } } },
    CHANNEL,
  );
  assert.deepEqual(deleted, {
    type: "delete",
    payload: { platform: "youtube", channel: "ucabcdefghijklmnopqrstuv", messageId: "LCC.msg-1" },
  });

  const banned = mapLiveChatMessage(
    {
      snippet: {
        type: "userBannedEvent",
        userBannedDetails: {
          banType: "temporary",
          banDurationSeconds: 60,
          bannedUserDetails: { channelId: "UCfan00000000000000000003" },
        },
      },
    },
    CHANNEL,
  );
  assert.equal(banned.type, "clear");
  if (banned.type === "clear") {
    assert.equal(banned.payload.userId, "UCfan00000000000000000003");
    assert.equal(banned.payload.durationSeconds, 60);
  }

  const ended = mapLiveChatMessage({ snippet: { type: "chatEndedEvent" } }, CHANNEL);
  assert.deepEqual(ended, { type: "clear", payload: { platform: "youtube", channel: "ucabcdefghijklmnopqrstuv" } });
});
