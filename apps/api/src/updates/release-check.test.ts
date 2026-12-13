import assert from "node:assert/strict";
import { test } from "node:test";
import { isNewerVersion } from "./app-version.js";
import { createReleaseChecker } from "./release-check.js";

test("release versions compare major.minor.patch only", () => {
  assert.equal(isNewerVersion("1.0.0", "0.9.9"), true);
  assert.equal(isNewerVersion("v1.2.0", "1.1.9"), true);
  assert.equal(isNewerVersion("1.0.0", "1.0.0"), false);
  assert.equal(isNewerVersion("1.0.0", "1.0.1"), false);
  assert.equal(isNewerVersion("1.2.3-beta", "1.0.0"), false);
});

test("a newer GitHub release is recorded and failures stay quiet", async () => {
  let calls = 0;
  const checker = createReleaseChecker({
    enabled: true,
    current: "0.1.0",
    fetch: async () => {
      calls += 1;
      if (calls === 1) return new Response("limited", { status: 403 });
      return Response.json({
        tag_name: "v1.4.0",
        html_url: "https://github.com/Salmon4neko-Studio/S4N-Donate-System-2.0/releases/tag/v1.4.0",
      });
    },
  });
  assert.equal(await checker.refresh(), null);
  assert.equal(checker.notice(), null);
  const notice = await checker.refresh();
  assert.equal(notice?.latest, "1.4.0");
  assert.equal(notice?.current, "0.1.0");
  assert.equal(notice?.htmlUrl.endsWith("/releases/tag/v1.4.0"), true);

  const disabled = createReleaseChecker({
    enabled: false,
    current: "9.9.9",
    fetch: async () => {
      throw new Error("should not fetch");
    },
  });
  assert.equal(await disabled.refresh(), null);
  assert.equal(disabled.notice(), null);
});

test("a failed refresh keeps the previous notice", async () => {
  let fail = false;
  const checker = createReleaseChecker({
    enabled: true,
    current: "0.0.1",
    fetch: async () => {
      if (fail) throw new Error("timeout");
      return Response.json({ tag_name: "v0.0.2", html_url: "https://github.com/Salmon4neko-Studio/S4N-Donate-System-2.0/releases/tag/v0.0.2" });
    },
  });
  assert.equal((await checker.refresh())?.latest, "0.0.2");
  fail = true;
  assert.equal((await checker.refresh())?.latest, "0.0.2");
});
