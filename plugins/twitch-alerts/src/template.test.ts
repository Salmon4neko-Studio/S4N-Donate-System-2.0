import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_TWITCH_ALERT_APPEARANCE, renderTwitchTemplate, tierLabel } from "./template.js";

test("templates replace known placeholders and leave unknown ones as text", () => {
  assert.equal(tierLabel("1000"), "一級");
  assert.equal(tierLabel("2000"), "二級");
  assert.equal(tierLabel("3000"), "三級");
  const title = renderTwitchTemplate(DEFAULT_TWITCH_ALERT_APPEARANCE.giftTemplate, {
    name: "小滿",
    count: "3",
    tier: "一級",
  });
  assert.equal(title, "小滿 贈送了 3 份訂閱");
  assert.equal(renderTwitchTemplate("你好 {unknown} {name}", { name: "A" }), "你好 {unknown} A");
  assert.equal(renderTwitchTemplate("{name}<b>", { name: "小<script>" }).includes("<b>"), true);
  assert.equal(renderTwitchTemplate("a\u0000b{name}", { name: "c" }), "abc");
});
