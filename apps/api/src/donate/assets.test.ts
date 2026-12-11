import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  DONATE_AVATAR_MAX_BYTES,
  DONATE_BANNER_MAX_BYTES,
  createDonateAssetStore,
  inspectDonateImage,
  safeAssetPath,
} from "./assets.js";
import { createTestApp, setupOperator, TEST_ORIGIN } from "../test/fixture.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00", "latin1");
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "utf8");

test("image inspection keeps png jpeg and webp, and rejects svg gif and mismatched types", async () => {
  const png = inspectDonateImage(PNG, "image/png", DONATE_BANNER_MAX_BYTES);
  assert.equal(png.ok, true);
  if (png.ok) {
    assert.equal(png.contentType, "image/png");
    assert.equal(Buffer.from(png.bytes).includes("<script>"), false);
  }

  const trailed = Buffer.concat([PNG, Buffer.from("<script>alert(1)</script>")]);
  const stripped = inspectDonateImage(trailed, "image/png", DONATE_BANNER_MAX_BYTES);
  assert.equal(stripped.ok, true);
  if (stripped.ok) assert.equal(Buffer.from(stripped.bytes).includes("<script>"), false);

  const jpeg = jpegWithExif();
  const cleaned = inspectDonateImage(jpeg, "image/jpeg", DONATE_BANNER_MAX_BYTES);
  assert.equal(cleaned.ok, true);
  if (cleaned.ok) {
    assert.equal(cleaned.contentType, "image/jpeg");
    assert.equal(Buffer.from(cleaned.bytes).includes("EXIF-SECRET"), false);
    assert.equal(Buffer.from(cleaned.bytes).includes("<script>"), false);
  }
  assert.equal(inspectDonateImage(jpeg, "image/jpg", DONATE_BANNER_MAX_BYTES).ok, true);

  const webp = webpWithExif();
  const webpOk = inspectDonateImage(webp, "image/webp", DONATE_BANNER_MAX_BYTES);
  assert.equal(webpOk.ok, true);
  if (webpOk.ok) assert.equal(Buffer.from(webpOk.bytes).includes("EXIF-SECRET"), false);

  assert.equal(inspectDonateImage(GIF, "image/gif", DONATE_BANNER_MAX_BYTES).ok, false);
  assert.equal(inspectDonateImage(GIF, "image/png", DONATE_BANNER_MAX_BYTES).ok, false);
  assert.equal(inspectDonateImage(SVG, "image/svg+xml", DONATE_BANNER_MAX_BYTES).ok, false);
  assert.equal(inspectDonateImage(PNG, "image/svg+xml", DONATE_BANNER_MAX_BYTES).ok, false);
  assert.equal(inspectDonateImage(PNG, "image/jpeg", DONATE_BANNER_MAX_BYTES).ok, false);
  assert.equal(inspectDonateImage(PNG, "", DONATE_BANNER_MAX_BYTES).ok, false);

  const overAvatar = Buffer.concat([PNG, Buffer.alloc(DONATE_AVATAR_MAX_BYTES)]);
  assert.deepEqual(inspectDonateImage(overAvatar, "image/png", DONATE_AVATAR_MAX_BYTES), { ok: false, reason: "too_large" });
  const overBanner = Buffer.concat([PNG, Buffer.alloc(DONATE_BANNER_MAX_BYTES)]);
  assert.deepEqual(inspectDonateImage(overBanner, "image/png", DONATE_BANNER_MAX_BYTES), { ok: false, reason: "too_large" });

  const dir = await mkdtemp(join(tmpdir(), "s4n-donate-"));
  assert.equal(safeAssetPath(dir, "../secret.png"), null);
  assert.equal(safeAssetPath(dir, `${"a".repeat(32)}.png/../../secret.png`), null);
  const store = createDonateAssetStore(dir);
  const saved = await store.save(PNG, "image/png", DONATE_BANNER_MAX_BYTES);
  assert.equal("name" in saved, true);
  if (!("name" in saved)) return;
  assert.match(saved.name, /^[a-f0-9]{32}\.png$/);
  const read = await store.read(saved.name);
  assert.equal(read?.contentType, "image/png");
  assert.equal(await store.read("../secret.png"), null);
});

test("asset routes require the operator, strip the client name, and serve with nosniff", async () => {
  const dir = await mkdtemp(join(tmpdir(), "s4n-donate-http-"));
  const fixture = createTestApp({ donateAssets: createDonateAssetStore(dir) });
  const cookie = await setupOperator(fixture.app);
  const headers = { origin: TEST_ORIGIN, cookie };

  const anonymous = await fixture.app.request("/api/donate/assets/banner", {
    method: "POST",
    headers: { origin: TEST_ORIGIN },
    body: form(PNG, "image/png", "banner.png"),
  });
  assert.equal(anonymous.status, 401);

  const crossSite = await fixture.app.request("/api/donate/assets/banner", {
    method: "POST",
    headers: { origin: "https://evil.example", cookie },
    body: form(PNG, "image/png", "banner.png"),
  });
  assert.equal(crossSite.status, 403);

  const svg = await fixture.app.request("/api/donate/assets/banner", {
    method: "POST",
    headers,
    body: form(SVG, "image/svg+xml", "banner.svg"),
  });
  assert.equal(svg.status, 422);
  const gif = await fixture.app.request("/api/donate/assets/avatar", {
    method: "POST",
    headers,
    body: form(GIF, "image/gif", "face.gif"),
  });
  assert.equal(gif.status, 422);
  const forged = await fixture.app.request("/api/donate/assets/banner", {
    method: "POST",
    headers,
    body: form(PNG, "image/jpeg", "../escape.png"),
  });
  assert.equal(forged.status, 422);

  const avatarTooBig = await fixture.app.request("/api/donate/assets/avatar", {
    method: "POST",
    headers,
    body: form(Buffer.alloc(DONATE_AVATAR_MAX_BYTES + 1), "image/png", "big.png"),
  });
  assert.equal(avatarTooBig.status, 422);
  assert.equal(((await avatarTooBig.json()) as { error?: string }).error, "too_large");

  const uploaded = await fixture.app.request("/api/donate/assets/banner", {
    method: "POST",
    headers,
    body: form(Buffer.concat([PNG, Buffer.from("<script>alert(1)</script>")]), "image/png", "../evil.svg"),
  });
  assert.equal(uploaded.status, 200);
  const editor = (await uploaded.json()) as { bannerUrl: string | null };
  assert.match(editor.bannerUrl ?? "", /^\/api\/donate\/assets\/[a-f0-9]{32}\.png$/);
  assert.equal((editor.bannerUrl ?? "").includes("evil"), false);
  assert.equal(JSON.stringify(editor).includes("<script>"), false);

  const served = await fixture.app.request(editor.bannerUrl ?? "");
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "image/png");
  assert.equal(served.headers.get("x-content-type-options"), "nosniff");
  assert.match(served.headers.get("cache-control") ?? "", /immutable/);
  assert.equal(Buffer.from(await served.arrayBuffer()).includes("<script>"), false);

  const traversed = await fixture.app.request("/api/donate/assets/..%2F..%2Fetc%2Fpasswd");
  assert.equal(traversed.status, 404);
  const missingName = await fixture.app.request(`/api/donate/assets/${"ab".repeat(16)}.png`);
  assert.equal(missingName.status, 404);

  const removed = await fixture.app.request("/api/donate/assets/banner", { method: "DELETE", headers });
  assert.equal(removed.status, 200);
  const after = (await removed.json()) as { bannerUrl: string | null };
  assert.equal(after.bannerUrl, null);
  assert.equal((await fixture.app.request(editor.bannerUrl ?? "")).status, 404);

  const guestDelete = await fixture.app.request("/api/donate/assets/avatar", { method: "DELETE", headers: { origin: TEST_ORIGIN } });
  assert.equal(guestDelete.status, 401);
});

function form(bytes: Buffer, mime: string, filename: string): FormData {
  const body = new FormData();
  body.append("file", new File([bytes], filename, { type: mime }));
  return body;
}

function jpegWithExif(): Buffer {
  const exif = Buffer.from("EXIF-SECRET");
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, exif.byteLength + 2]), exif]);
  const frame = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00]);
  const scan = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xff, 0xd9]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, frame, scan, Buffer.from("<script>")]);
}

function webpWithExif(): Buffer {
  const image = Buffer.concat([
    Buffer.from("VP8L"),
    u32(5),
    Buffer.from([0x2f, 0x00, 0x00, 0x00, 0x00, 0x00]),
  ]);
  const secret = Buffer.from("EXIF-SECRET");
  const exif = Buffer.concat([Buffer.from("EXIF"), u32(secret.byteLength), secret, Buffer.from([0])]);
  const chunks = Buffer.concat([image, exif]);
  return Buffer.concat([Buffer.from("RIFF"), u32(4 + chunks.byteLength), Buffer.from("WEBP"), chunks]);
}

function u32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeUInt32LE(value);
  return out;
}
