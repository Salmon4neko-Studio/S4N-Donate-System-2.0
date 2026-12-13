import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accentForeground,
  DEFAULT_ACCENT,
  DEFAULT_DONATE_TITLE,
  donatePageMessage,
  normalizeHttpsUrl,
  validateDonatePageUpdate,
} from "./page.js";
import { createTestApp, setupOperator, TEST_ORIGIN } from "../test/fixture.js";

const bounds = { min: 30, max: 20_000 };

test("accent text stays white on the default orange and follows contrast otherwise", () => {
  assert.equal(accentForeground("#F28500"), "#ffffff");
  assert.equal(accentForeground(DEFAULT_ACCENT), "#ffffff");
  assert.equal(accentForeground("#ffffff"), "#1a1512");
  assert.equal(accentForeground("#f3eee6"), "#1a1512");
  assert.equal(accentForeground("#111111"), "#ffffff");
  assert.equal(accentForeground("not-a-color"), "#ffffff");
});

test("donate page settings reject bad colors, links, amounts, and html-looking controls", () => {
  const saved = validateDonatePageUpdate(pageBody(), null, bounds);
  assert.equal(saved.ok, true);
  if (saved.ok) {
    assert.equal(saved.value.accentColor, DEFAULT_ACCENT);
    assert.equal(saved.value.title, DEFAULT_DONATE_TITLE);
    assert.deepEqual(saved.value.presetAmounts, [50, 100, 300, 500, 1000]);
    assert.equal(saved.value.bio.includes("\n"), true);
  }

  assert.equal(validateDonatePageUpdate(pageBody({ accentColor: "#gg0000" }), null, bounds).ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ accentColor: "#ffff" }), null, bounds).ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ backgroundKind: "color", backgroundColor: "orange" }), null, bounds).ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ backgroundKind: "image" }), null, bounds).ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ title: "第一行\n第二行" }), null, bounds).ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ bio: `有人\u202E藏了字` }), null, bounds).ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ minAmount: 10 }), null, bounds).ok, false);
  assert.equal(donatePageMessage("min_below_provider", bounds).includes("金流下限 30"), true);
  assert.equal(validateDonatePageUpdate(pageBody({ minAmount: 30_000 }), null, bounds).ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ minAmount: 100, presetAmounts: [50, 100] }), null, bounds).ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ presetAmounts: [30, 40, 50, 60, 70, 80, 90] }), null, bounds).ok, false);

  const script = validateDonatePageUpdate(pageBody({ bio: "你好\n<script>alert(1)</script>" }), null, bounds);
  assert.equal(script.ok, true);
  if (script.ok) assert.equal(script.value.bio, "你好\n<script>alert(1)</script>");

  const links = validateDonatePageUpdate(
    pageBody({
      socialLinks: [{ platform: "twitch", label: "實況", url: "https://www.twitch.tv/example" }],
    }),
    null,
    bounds,
  );
  assert.equal(links.ok, true);
  assert.equal(normalizeHttpsUrl("http://example.com/a"), null);
  assert.equal(normalizeHttpsUrl("javascript:alert(1)"), null);
  assert.equal(normalizeHttpsUrl("https://user:secret@example.com/a"), null);
  assert.equal(normalizeHttpsUrl("https://localhost/secret"), null);
  assert.equal(
    validateDonatePageUpdate(
      pageBody({ socialLinks: [{ platform: "website", label: "網站", url: "http://example.com" }] }),
      null,
      bounds,
    ).ok,
    false,
  );
  assert.equal(
    validateDonatePageUpdate(
      pageBody({ socialLinks: [{ platform: "tiktok", label: "抖音", url: "https://example.com" }] }),
      null,
      bounds,
    ).ok,
    false,
  );
});

test("saving the donate page requires the operator session and a dashboard origin", async () => {
  const { app } = createTestApp();
  const anonymous = await app.request("/api/donate/page", {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify(pageBody()),
  });
  assert.equal(anonymous.status, 401);

  const cookie = await setupOperator(app);
  const crossSite = await app.request("/api/donate/page", {
    method: "PUT",
    headers: { origin: "https://evil.example", cookie, "content-type": "application/json" },
    body: JSON.stringify(pageBody({ title: "被改掉了" })),
  });
  assert.equal(crossSite.status, 403);

  const saved = await app.request("/api/donate/page", {
    method: "PUT",
    headers: { origin: TEST_ORIGIN, cookie, "content-type": "application/json" },
    body: JSON.stringify(pageBody({ title: "夜雨的贊助箱", minAmount: 100, presetAmounts: [100, 300] })),
  });
  assert.equal(saved.status, 200);
  const editor = (await saved.json()) as { title: string; minAmount: number; accentText: string; siteName: string };
  assert.equal(editor.title, "夜雨的贊助箱");
  assert.equal(editor.minAmount, 100);
  assert.equal(editor.accentText, "#ffffff");
  assert.equal(editor.siteName, "");

  const options = await app.request("/api/donate/options");
  const listed = (await options.json()) as { minAmount: number; page: { title: string; bio: string; siteName: string | null } };
  assert.equal(listed.minAmount, 100);
  assert.equal(listed.page.title, "夜雨的贊助箱");
  assert.equal(listed.page.siteName, null);
  assert.equal(listed.page.bio.includes("<script>"), false);
});

test("donate page site name is optional plain text and is returned to the public page", async () => {
  const tooLong = validateDonatePageUpdate(pageBody({ siteName: "名".repeat(61) }), null, bounds);
  assert.equal(tooLong.ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ siteName: "第一行\n第二行" }), null, bounds).ok, false);
  assert.equal(validateDonatePageUpdate(pageBody({ siteName: `有人\u202E藏了字` }), null, bounds).ok, false);
  assert.equal(donatePageMessage("site_name_invalid", bounds).includes("60"), true);
  const blank = validateDonatePageUpdate(pageBody({ siteName: "   " }), null, bounds);
  assert.equal(blank.ok, true);
  if (blank.ok) assert.equal(blank.value.siteName, null);
  const markup = validateDonatePageUpdate(pageBody({ siteName: "<b>夜雨</b>" }), null, bounds);
  assert.equal(markup.ok, true);
  if (markup.ok) assert.equal(markup.value.siteName, "<b>夜雨</b>");

  const { app } = createTestApp();
  const cookie = await setupOperator(app);
  const headers = { origin: TEST_ORIGIN, cookie, "content-type": "application/json" };
  const named = await app.request("/api/donate/page", {
    method: "PUT",
    headers,
    body: JSON.stringify(pageBody({ siteName: "  夜雨的頻道  " })),
  });
  assert.equal(named.status, 200);
  const editor = (await named.json()) as { siteName: string };
  assert.equal(editor.siteName, "夜雨的頻道");

  const kept = await app.request("/api/donate/page", {
    method: "PUT",
    headers,
    body: JSON.stringify(pageBody({ title: "夜雨的贊助箱" })),
  });
  assert.equal(kept.status, 200);
  assert.equal(((await kept.json()) as { siteName: string }).siteName, "夜雨的頻道");

  const cleared = await app.request("/api/donate/page", {
    method: "PUT",
    headers,
    body: JSON.stringify(pageBody({ siteName: "" })),
  });
  assert.equal(cleared.status, 200);
  assert.equal(((await cleared.json()) as { siteName: string }).siteName, "");

  const again = await app.request("/api/donate/page", {
    method: "PUT",
    headers,
    body: JSON.stringify(pageBody({ siteName: "夜雨的頻道" })),
  });
  assert.equal(again.status, 200);
  const options = await app.request("/api/donate/options");
  const listed = (await options.json()) as { page: { siteName: string | null; title: string } };
  assert.equal(listed.page.siteName, "夜雨的頻道");
  assert.equal(listed.page.title, DEFAULT_DONATE_TITLE);
});

function pageBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: DEFAULT_DONATE_TITLE,
    bio: "第一行\n第二行",
    accentColor: "#F28500",
    backgroundKind: "theme",
    backgroundColor: "",
    socialLinks: [],
    presetAmounts: [50, 100, 300, 500, 1000],
    minAmount: 30,
    ...overrides,
  };
}
