const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const CHANNELS_URL = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";

export interface GoogleTokenSet {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/** Exchanges an authorization code. Returns null on any failure and does not include the upstream body. */
export async function exchangeGoogleCode(
  fetchImpl: typeof fetch,
  input: { clientId: string; clientSecret: string; code: string; redirectUri: string; verifier: string },
): Promise<GoogleTokenSet | null> {
  const body = await postForm(fetchImpl, TOKEN_URL, {
    client_id: input.clientId,
    client_secret: input.clientSecret,
    code: input.code,
    code_verifier: input.verifier,
    grant_type: "authorization_code",
    redirect_uri: input.redirectUri,
  });
  return readToken(body, true);
}

export async function refreshGoogleAccess(
  fetchImpl: typeof fetch,
  input: { clientId: string; clientSecret: string; refreshToken: string },
): Promise<GoogleTokenSet | null> {
  const body = await postForm(fetchImpl, TOKEN_URL, {
    client_id: input.clientId,
    client_secret: input.clientSecret,
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
  });
  const token = readToken(body, false);
  if (token === null) return null;
  if (token.refreshToken === "") token.refreshToken = input.refreshToken;
  return token;
}

export async function googleChannel(
  fetchImpl: typeof fetch,
  accessToken: string,
): Promise<{ id: string; title: string } | null> {
  let response: Response;
  try {
    response = await fetchImpl(CHANNELS_URL, { headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" } });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (!isRecord(body) || !Array.isArray(body.items) || !isRecord(body.items[0])) return null;
  const item = body.items[0];
  const snippet = isRecord(item.snippet) ? item.snippet : null;
  if (typeof item.id !== "string" || snippet === null || typeof snippet.title !== "string") return null;
  return { id: item.id, title: snippet.title };
}

export async function revokeGoogle(fetchImpl: typeof fetch, token: string): Promise<void> {
  if (token.trim() === "") return;
  try {
    await postForm(fetchImpl, REVOKE_URL, { token });
  } catch {
    // Disconnect still deletes the local copy when Google is unreachable.
  }
}

async function postForm(fetchImpl: typeof fetch, url: string, fields: Record<string, string>): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(fields),
  });
  if (!response.ok) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function readToken(body: unknown, requireRefresh: boolean): GoogleTokenSet | null {
  if (!isRecord(body) || typeof body.access_token !== "string" || body.access_token === "") return null;
  const refresh = typeof body.refresh_token === "string" ? body.refresh_token : "";
  if (requireRefresh && refresh === "") return null;
  const expiresIn = typeof body.expires_in === "number" && Number.isFinite(body.expires_in) ? body.expires_in : 3600;
  return { accessToken: body.access_token, refreshToken: refresh, expiresIn };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
