/**
 * Where the browser should call the API.
 * Leave VITE_API_URL unset. Dev proxies /api and /ws, and production does too.
 */
export function apiOrigin(): string {
  const configured = import.meta.env.VITE_API_URL;
  if (typeof configured === "string" && configured.trim() !== "") {
    return configured.trim().replace(/\/$/, "");
  }
  return window.location.origin;
}

/** Same-origin HTTP call. The pathname replaces anything on `origin`. */
export function overlayHttpUrl(origin: string, pathname: string, params: Readonly<Record<string, string>>): string {
  const url = new URL(origin);
  url.pathname = pathname;
  url.search = "";
  url.hash = "";
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

/** WebSocket on the same host as `origin`, upgrading http to ws and https to wss. */
export function overlaySocketUrl(origin: string, params: Readonly<Record<string, string>>): string {
  const url = new URL(overlayHttpUrl(origin, "/ws/overlay", params));
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}
