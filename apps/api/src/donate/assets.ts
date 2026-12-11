import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { isAbsolute, resolve, sep } from "node:path";

export const DONATE_BANNER_MAX_BYTES = 5 * 1024 * 1024;
export const DONATE_AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const DONATE_BACKGROUND_MAX_BYTES = 5 * 1024 * 1024;
const MAX_EDGE = 8_000;

export type DonateAssetSlot = "banner" | "avatar" | "background";
export type DonateImageKind = "png" | "jpeg" | "webp";

export const DONATE_ASSET_MAX_BYTES: Record<DonateAssetSlot, number> = {
  banner: DONATE_BANNER_MAX_BYTES,
  avatar: DONATE_AVATAR_MAX_BYTES,
  background: DONATE_BACKGROUND_MAX_BYTES,
};

const MIME_BY_KIND: Record<DonateImageKind, readonly string[]> = {
  png: ["image/png"],
  jpeg: ["image/jpeg", "image/jpg", "image/pjpeg"],
  webp: ["image/webp"],
};

const CONTENT_TYPE: Record<DonateImageKind, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const EXTENSION: Record<DonateImageKind, string> = {
  png: "png",
  jpeg: "jpg",
  webp: "webp",
};

const ASSET_NAME = /^[a-f0-9]{32}\.(png|jpg|webp)$/;
const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const PNG_KEEP_ANCILLARY = new Set(["tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "bKGD", "pHYs", "sBIT"]);
const JPEG_FRAME = new Set([0xc0, 0xc1, 0xc2]);

export type ImageCheck =
  | { ok: true; kind: DonateImageKind; contentType: string; bytes: Uint8Array }
  | { ok: false; reason: "too_large" | "invalid" };

/**
 * Accept PNG, JPEG, and WebP only after the container matches the declared MIME.
 * SVG and GIF never pass. The returned bytes drop text metadata and anything
 * after the image end marker, then the caller stores them under a random name.
 */
export function inspectDonateImage(bytes: Uint8Array, mime: string, maxBytes: number): ImageCheck {
  if (bytes.byteLength > maxBytes) return { ok: false, reason: "too_large" };
  const sanitized = sanitizeImage(bytes);
  if (sanitized === null || sanitized.bytes.byteLength > maxBytes) return { ok: false, reason: "invalid" };
  const declared = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!MIME_BY_KIND[sanitized.kind].includes(declared)) return { ok: false, reason: "invalid" };
  return { ok: true, kind: sanitized.kind, contentType: CONTENT_TYPE[sanitized.kind], bytes: sanitized.bytes };
}

export function isDonateAssetSlot(value: string): value is DonateAssetSlot {
  return value === "banner" || value === "avatar" || value === "background";
}

export function isDonateAssetName(name: string): boolean {
  return ASSET_NAME.test(name);
}

export function donateAssetPath(name: string | null): string | null {
  if (name === null || !isDonateAssetName(name)) return null;
  return `/api/donate/assets/${name}`;
}

export function safeAssetPath(directory: string, name: string): string | null {
  if (!isDonateAssetName(name)) return null;
  if (name.includes("/") || name.includes("\\") || name.includes("\0")) return null;
  const root = resolve(directory);
  const full = resolve(root, name);
  if (full !== root + sep + name) return null;
  if (isAbsolute(name)) return null;
  return full;
}

export interface StoredAsset {
  bytes: Buffer;
  contentType: string;
}

export interface DonateAssetStore {
  directory: string;
  save(
    bytes: Uint8Array,
    mime: string,
    maxBytes: number,
  ): Promise<{ name: string } | { error: "too_large" | "invalid" }>;
  read(name: string): Promise<StoredAsset | null>;
  remove(name: string): Promise<void>;
}

export function createDonateAssetStore(directory: string): DonateAssetStore {
  const root = resolve(directory);
  return {
    directory: root,
    async save(bytes, mime, maxBytes) {
      const checked = inspectDonateImage(bytes, mime, maxBytes);
      if (!checked.ok) return { error: checked.reason };
      await mkdir(root, { recursive: true });
      const name = `${randomBytes(16).toString("hex")}.${EXTENSION[checked.kind]}`;
      const path = safeAssetPath(root, name);
      if (path === null) return { error: "invalid" };
      await writeFile(path, checked.bytes);
      return { name };
    },
    async read(name) {
      const path = safeAssetPath(root, name);
      if (path === null) return null;
      try {
        const stored = await readFile(path);
        const sanitized = sanitizeImage(stored);
        if (sanitized === null || !name.endsWith(`.${EXTENSION[sanitized.kind]}`)) return null;
        return { bytes: Buffer.from(sanitized.bytes), contentType: CONTENT_TYPE[sanitized.kind] };
      } catch {
        return null;
      }
    },
    async remove(name) {
      const path = safeAssetPath(root, name);
      if (path === null) return;
      await rm(path, { force: true });
    },
  };
}

function sanitizeImage(bytes: Uint8Array): { kind: DonateImageKind; bytes: Uint8Array } | null {
  const png = sanitizePng(bytes);
  if (png !== null) return { kind: "png", bytes: png };
  const jpeg = sanitizeJpeg(bytes);
  if (jpeg !== null) return { kind: "jpeg", bytes: jpeg };
  const webp = sanitizeWebp(bytes);
  if (webp !== null) return { kind: "webp", bytes: webp };
  return null;
}

function sanitizePng(bytes: Uint8Array): Uint8Array | null {
  if (bytes.byteLength < PNG_SIGNATURE.byteLength || !startsWith(bytes, PNG_SIGNATURE)) return null;
  const parts: Uint8Array[] = [PNG_SIGNATURE];
  let offset = PNG_SIGNATURE.byteLength;
  let sawHeader = false;
  let sawData = false;
  let sawEnd = false;
  let chunks = 0;
  while (!sawEnd && offset + 12 <= bytes.byteLength) {
    const length = readU32be(bytes, offset);
    if (length === null || offset + 12 + length > bytes.byteLength) return null;
    const type = ascii(bytes, offset + 4, offset + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    const crcAt = offset + 8 + length;
    const expected = readU32be(bytes, crcAt);
    if (expected === null || crc32(bytes.subarray(offset + 4, crcAt)) !== expected) return null;
    if (chunks === 0 && type !== "IHDR") return null;
    if (type === "IHDR") {
      if (sawHeader || length !== 13) return null;
      const width = readU32be(bytes, offset + 8);
      const height = readU32be(bytes, offset + 12);
      if (width === null || height === null || !edgeOk(width, height)) return null;
      sawHeader = true;
    }
    if (type === "IDAT") sawData = true;
    if (type === "IEND") {
      if (length !== 0) return null;
      sawEnd = true;
    }
    const critical = type.charCodeAt(0) >= 65 && type.charCodeAt(0) <= 90;
    if (critical || PNG_KEEP_ANCILLARY.has(type)) parts.push(bytes.subarray(offset, crcAt + 4));
    offset = crcAt + 4;
    chunks += 1;
    if (chunks > 128) return null;
  }
  if (!sawHeader || !sawData || !sawEnd) return null;
  return concat(parts);
}

function sanitizeJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [Uint8Array.of(0xff, 0xd8)];
  let offset = 2;
  let sawFrame = false;
  while (offset < bytes.byteLength) {
    if (bytes[offset] !== 0xff) return null;
    offset += 1;
    while (offset < bytes.byteLength && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.byteLength) return null;
    const marker = bytes[offset] ?? 0;
    offset += 1;
    if (marker === 0xd9) {
      if (!sawFrame) return null;
      parts.push(Uint8Array.of(0xff, 0xd9));
      return concat(parts);
    }
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) return null;
    if (offset + 1 >= bytes.byteLength) return null;
    const length = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
    if (length < 2 || offset + length > bytes.byteLength) return null;
    const segment = bytes.subarray(offset, offset + length);
    if (marker === 0xda) {
      if (!sawFrame) return null;
      const scan = jpegScanEnd(bytes, offset + length);
      if (scan === null) return null;
      parts.push(Uint8Array.of(0xff, marker));
      parts.push(segment);
      parts.push(bytes.subarray(offset + length, scan));
      return concat(parts);
    }
    const metadata = marker === 0xfe || marker === 0xe1 || marker === 0xed;
    if (!metadata) {
      if (JPEG_FRAME.has(marker)) {
        if (segment.byteLength < 8) return null;
        const height = ((segment[3] ?? 0) << 8) | (segment[4] ?? 0);
        const width = ((segment[5] ?? 0) << 8) | (segment[6] ?? 0);
        if (!edgeOk(width, height)) return null;
        sawFrame = true;
      }
      parts.push(Uint8Array.of(0xff, marker));
      parts.push(segment);
    }
    offset += length;
  }
  return null;
}

function jpegScanEnd(bytes: Uint8Array, start: number): number | null {
  for (let index = start; index + 1 < bytes.byteLength; index += 1) {
    if (bytes[index] !== 0xff) continue;
    let markerAt = index + 1;
    while (markerAt < bytes.byteLength && bytes[markerAt] === 0xff) markerAt += 1;
    if (markerAt >= bytes.byteLength) return null;
    const marker = bytes[markerAt] ?? 0;
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
      index = markerAt;
      continue;
    }
    if (marker === 0xd9) return markerAt + 1;
    return null;
  }
  return null;
}

function sanitizeWebp(bytes: Uint8Array): Uint8Array | null {
  if (bytes.byteLength < 12 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 12) !== "WEBP") return null;
  const declared = readU32le(bytes, 4);
  if (declared === null || declared < 4 || 8 + declared > bytes.byteLength) return null;
  const end = 8 + declared;
  const chunks: Uint8Array[] = [];
  let offset = 12;
  let sawImage = false;
  while (offset + 8 <= end) {
    const fourcc = ascii(bytes, offset, offset + 4);
    if (!/^[A-Za-z0-9 ]{4}$/.test(fourcc)) return null;
    const size = readU32le(bytes, offset + 4);
    if (size === null) return null;
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > end) return null;
    const padded = dataEnd + (size & 1);
    if (padded > end) return null;
    const payload = bytes.subarray(dataStart, dataEnd);
    if (fourcc === "VP8X") {
      if (!vp8xOk(payload)) return null;
      const copy = bytes.slice(offset, padded);
      copy[8] = (copy[8] ?? 0) & ~0b0000_1100;
      chunks.push(copy);
      sawImage = true;
    } else if (fourcc === "VP8 ") {
      if (!vp8Ok(payload)) return null;
      chunks.push(bytes.subarray(offset, padded));
      sawImage = true;
    } else if (fourcc === "VP8L") {
      if (!vp8lOk(payload)) return null;
      chunks.push(bytes.subarray(offset, padded));
      sawImage = true;
    } else if (fourcc !== "EXIF" && fourcc !== "XMP ") {
      chunks.push(bytes.subarray(offset, padded));
    }
    offset = padded;
  }
  if (offset !== end || !sawImage) return null;
  return buildWebp(chunks);
}

function vp8xOk(payload: Uint8Array): boolean {
  if (payload.byteLength < 10) return false;
  const width = 1 + readU24le(payload, 4);
  const height = 1 + readU24le(payload, 7);
  return edgeOk(width, height);
}

function vp8Ok(payload: Uint8Array): boolean {
  if (payload.byteLength < 10 || ((payload[0] ?? 0) & 1) !== 0) return false;
  if (payload[3] !== 0x9d || payload[4] !== 0x01 || payload[5] !== 0x2a) return false;
  const width = (payload[6] ?? 0) | (((payload[7] ?? 0) & 0x3f) << 8);
  const height = (payload[8] ?? 0) | (((payload[9] ?? 0) & 0x3f) << 8);
  return edgeOk(width, height);
}

function vp8lOk(payload: Uint8Array): boolean {
  if (payload.byteLength < 5 || payload[0] !== 0x2f) return false;
  const bits =
    (payload[1] ?? 0) |
    ((payload[2] ?? 0) << 8) |
    ((payload[3] ?? 0) << 16) |
    ((payload[4] ?? 0) << 24);
  const width = (bits & 0x3fff) + 1;
  const height = ((bits >>> 14) & 0x3fff) + 1;
  return edgeOk(width, height);
}

function buildWebp(chunks: Uint8Array[]): Uint8Array {
  const body = concat(chunks);
  const size = 4 + body.byteLength;
  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46]);
  header[4] = size & 0xff;
  header[5] = (size >>> 8) & 0xff;
  header[6] = (size >>> 16) & 0xff;
  header[7] = (size >>> 24) & 0xff;
  header.set([0x57, 0x45, 0x42, 0x50], 8);
  return concat([header, body]);
}

function edgeOk(width: number, height: number): boolean {
  return width >= 1 && height >= 1 && width <= MAX_EDGE && height <= MAX_EDGE;
}

function startsWith(bytes: Uint8Array, prefix: Uint8Array): boolean {
  for (let index = 0; index < prefix.byteLength; index += 1) {
    if (bytes[index] !== prefix[index]) return false;
  }
  return true;
}

function readU32be(bytes: Uint8Array, offset: number): number | null {
  if (offset + 4 > bytes.byteLength) return null;
  return (
    ((bytes[offset] ?? 0) << 24) |
    ((bytes[offset + 1] ?? 0) << 16) |
    ((bytes[offset + 2] ?? 0) << 8) |
    (bytes[offset + 3] ?? 0)
  ) >>> 0;
}

function readU32le(bytes: Uint8Array, offset: number): number | null {
  if (offset + 4 > bytes.byteLength) return null;
  return (
    (bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16) |
    ((bytes[offset + 3] ?? 0) << 24)
  ) >>> 0;
}

function readU24le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16);
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let size = 0;
  for (const part of parts) size += part.byteLength;
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let value = 0; value < 256; value += 1) {
    let crc = value;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) === 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[value] = crc >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
