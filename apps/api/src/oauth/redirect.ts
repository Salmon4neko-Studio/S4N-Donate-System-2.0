export function oauthRedirectUri(dashboardOrigin: string, provider: "youtube" | "twitch"): string {
  return `${dashboardOrigin}/api/oauth/${provider}/callback`;
}
