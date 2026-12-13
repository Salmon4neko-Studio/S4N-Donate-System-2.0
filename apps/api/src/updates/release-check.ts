import { isNewerVersion } from "./app-version.js";

const RELEASE_URL = "https://api.github.com/repos/Salmon4neko-Studio/S4N-Donate-System-2.0/releases/latest";
const TIMEOUT_MS = 4_000;

export interface CoreUpdate {
  current: string;
  latest: string;
  htmlUrl: string;
}

export interface ReleaseChecker {
  readonly enabled: boolean;
  current(): string;
  notice(): CoreUpdate | null;
  refresh(): Promise<CoreUpdate | null>;
  start(): () => void;
}

export function createReleaseChecker(options: {
  enabled: boolean;
  current: string;
  fetch?: typeof fetch;
  now?: () => number;
}): ReleaseChecker {
  let notice: CoreUpdate | null = null;
  const fetchImpl = options.fetch ?? fetch;

  async function refresh(): Promise<CoreUpdate | null> {
    if (!options.enabled) return null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetchImpl(RELEASE_URL, {
          signal: controller.signal,
          headers: {
            accept: "application/vnd.github+json",
            "user-agent": "s4n-donate-system",
          },
        });
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok) return notice;
      const body = (await response.json()) as { tag_name?: unknown; html_url?: unknown };
      if (typeof body.tag_name !== "string") return notice;
      const latest = body.tag_name.trim().replace(/^v/, "");
      if (!isNewerVersion(latest, options.current)) {
        notice = null;
        return null;
      }
      const htmlUrl =
        typeof body.html_url === "string" && body.html_url.startsWith("https://github.com/")
          ? body.html_url
          : `https://github.com/Salmon4neko-Studio/S4N-Donate-System-2.0/releases/tag/v${latest}`;
      notice = { current: options.current, latest, htmlUrl };
      return notice;
    } catch {
      return notice;
    }
  }

  return {
    enabled: options.enabled,
    current: () => options.current,
    notice: () => notice,
    refresh,
    start() {
      if (!options.enabled) return () => undefined;
      void refresh();
      const timer = setInterval(() => {
        void refresh();
      }, 6 * 60 * 60 * 1000);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
}
