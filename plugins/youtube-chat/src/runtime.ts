export type YouTubePhase = "unlinked" | "waiting" | "reading" | "quota" | "error";

export interface YouTubeRuntime {
  phase: YouTubePhase;
}

let runtime: YouTubeRuntime = { phase: "unlinked" };

export function readYouTubeRuntime(): YouTubeRuntime {
  return { phase: runtime.phase };
}

export function writeYouTubeRuntime(phase: YouTubePhase): void {
  runtime = { phase };
}

export type YouTubeAccess =
  | { ok: true; token: string }
  | { ok: false; reason: "unlinked" | "error" };

export interface YouTubeLiveAuth {
  accessToken(): Promise<YouTubeAccess>;
}

const unlinkedAuth: YouTubeLiveAuth = {
  async accessToken() {
    return { ok: false, reason: "unlinked" };
  },
};

let auth: YouTubeLiveAuth = unlinkedAuth;

/** The API process installs the token refresher. Tests can pass their own auth. */
export function bindYouTubeLiveAuth(next: YouTubeLiveAuth): void {
  auth = next;
}

export function currentYouTubeAuth(): YouTubeLiveAuth {
  return auth;
}
