import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Running app version. Root package.json in dev, app-version.json in the API image. */
export function readAppVersion(): string {
  const fromEnv = process.env.S4N_APP_VERSION?.trim();
  if (fromEnv !== undefined && fromEnv !== "") return fromEnv;
  const candidates = [
    resolve(import.meta.dirname, "../../../../package.json"),
    resolve(process.env.S4N_REPO_ROOT ?? "", "package.json"),
    resolve(process.env.S4N_REPO_ROOT ?? "", "app-version.json"),
    resolve(import.meta.dirname, "../../app-version.json"),
  ];
  for (const path of candidates) {
    const version = readVersionFile(path);
    if (version !== null) return version;
  }
  return "0.0.0";
}

function readVersionFile(path: string): string | null {
  if (path.trim() === "" || !existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { version?: unknown };
    if (typeof parsed.version !== "string" || parsed.version.trim() === "") return null;
    return parsed.version.trim();
  } catch {
    return null;
  }
}

/** True when `latest` is a higher major.minor.patch than `current`. */
export function isNewerVersion(latest: string, current: string): boolean {
  const next = parseRelease(latest);
  const running = parseRelease(current);
  if (next === null || running === null) return false;
  for (let index = 0; index < 3; index += 1) {
    const delta = next[index]! - running[index]!;
    if (delta !== 0) return delta > 0;
  }
  return false;
}

function parseRelease(value: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  if (match === null) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}
