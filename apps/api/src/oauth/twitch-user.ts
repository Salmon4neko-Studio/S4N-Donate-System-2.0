const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const VALIDATE_URL = "https://id.twitch.tv/oauth2/validate";
const REVOKE_URL = "https://id.twitch.tv/oauth2/revoke";
const USERS_URL = "https://api.twitch.tv/helix/users";

export interface TwitchTokenSet {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export async function exchangeTwitchCode(
  fetchImpl: typeof fetch,
  input: { clientId: string; clientSecret: string; code: string; redirectUri: string; verifier: string },
): Promise<TwitchTokenSet | null> {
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

export async function refreshTwitchAccess(
  fetchImpl: typeof fetch,
  input: { clientId: string; clientSecret: string; refreshToken: string },
): Promise<TwitchTokenSet | null> {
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

/** Twitch requires a validate call about once an hour. The header scheme is `OAuth`, not Bearer. */
export async function validateTwitchToken(
  fetchImpl: typeof fetch,
  accessToken: string,
): Promise<{ userId: string; login: string; expiresIn: number } | null> {
  let response: Response;
  try {
    response = await fetchImpl(VALIDATE_URL, {
      headers: { authorization: `OAuth ${accessToken}`, accept: "application/json" },
    });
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
  if (!isRecord(body) || typeof body.user_id !== "string" || typeof body.login !== "string") return null;
  const expiresIn = typeof body.expires_in === "number" && Number.isFinite(body.expires_in) ? body.expires_in : 0;
  return { userId: body.user_id, login: body.login, expiresIn };
}

export async function twitchDisplayName(
  fetchImpl: typeof fetch,
  clientId: string,
  accessToken: string,
): Promise<{ id: string; login: string; displayName: string } | null> {
  let response: Response;
  try {
    response = await fetchImpl(USERS_URL, {
      headers: {
        "client-id": clientId,
        authorization: `Bearer ${accessToken}`,
        accept: "application/json",
      },
    });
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
  if (!isRecord(body) || !Array.isArray(body.data) || !isRecord(body.data[0])) return null;
  const user = body.data[0];
  if (typeof user.id !== "string" || typeof user.login !== "string" || typeof user.display_name !== "string") return null;
  return { id: user.id, login: user.login, displayName: user.display_name };
}

export async function revokeTwitch(fetchImpl: typeof fetch, clientId: string, token: string): Promise<void> {
  if (clientId.trim() === "" || token.trim() === "") return;
  try {
    await postForm(fetchImpl, REVOKE_URL, { client_id: clientId, token });
  } catch {
    // Local deletion still proceeds when Twitch cannot be reached.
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

function readToken(body: unknown, requireRefresh: boolean): TwitchTokenSet | null {
  if (!isRecord(body) || typeof body.access_token !== "string" || body.access_token === "") return null;
  const refresh = typeof body.refresh_token === "string" ? body.refresh_token : "";
  if (requireRefresh && refresh === "") return null;
  const expiresIn = typeof body.expires_in === "number" && Number.isFinite(body.expires_in) ? body.expires_in : 3600;
  return { accessToken: body.access_token, refreshToken: refresh, expiresIn };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
