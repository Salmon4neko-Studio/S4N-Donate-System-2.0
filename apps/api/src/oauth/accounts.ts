import { openSecret, providerSecretAad, sealSecret } from "../crypto/secret-box.js";
import type { PaymentProviderStore } from "../payments/provider-store.js";

export type OAuthAccountProvider = "youtube" | "twitch";

const PROVIDER_ID: Record<OAuthAccountProvider, string> = {
  youtube: "oauth.youtube",
  twitch: "oauth.twitch",
};

const FIELD = "bundle";

export interface OAuthBundle {
  refreshToken: string;
  accessToken: string;
  accessExpiresAt: number;
  channelId: string;
  channelName: string;
  login: string;
  broadcasterId: string;
  validatedAt: number;
}

export function emptyOAuthBundle(refreshToken: string): OAuthBundle {
  return {
    refreshToken,
    accessToken: "",
    accessExpiresAt: 0,
    channelId: "",
    channelName: "",
    login: "",
    broadcasterId: "",
    validatedAt: 0,
  };
}

export async function readOAuthBundle(
  store: PaymentProviderStore,
  masterKey: Buffer,
  provider: OAuthAccountProvider,
): Promise<OAuthBundle | null> {
  let sealed: Awaited<ReturnType<PaymentProviderStore["readSealed"]>>;
  try {
    sealed = await store.readSealed(PROVIDER_ID[provider]);
  } catch {
    return null;
  }
  const blob = sealed[FIELD];
  if (blob === undefined) return null;
  try {
    const opened = openSecret(blob, masterKey, providerSecretAad(PROVIDER_ID[provider], FIELD));
    return parseBundle(opened);
  } catch {
    return null;
  }
}

export async function writeOAuthBundle(
  store: PaymentProviderStore,
  masterKey: Buffer,
  provider: OAuthAccountProvider,
  bundle: OAuthBundle,
): Promise<void> {
  const sealed = sealSecret(JSON.stringify(bundle), masterKey, providerSecretAad(PROVIDER_ID[provider], FIELD));
  await store.writeSecrets(PROVIDER_ID[provider], { [FIELD]: sealed });
}

export async function deleteOAuthBundle(
  store: PaymentProviderStore,
  provider: OAuthAccountProvider,
): Promise<void> {
  await store.deleteSecrets(PROVIDER_ID[provider], [FIELD]);
}

export function parseBundle(raw: string): OAuthBundle | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.refreshToken !== "string" || parsed.refreshToken.trim() === "") return null;
  return {
    refreshToken: parsed.refreshToken,
    accessToken: typeof parsed.accessToken === "string" ? parsed.accessToken : "",
    accessExpiresAt: typeof parsed.accessExpiresAt === "number" && Number.isFinite(parsed.accessExpiresAt) ? parsed.accessExpiresAt : 0,
    channelId: typeof parsed.channelId === "string" ? parsed.channelId : "",
    channelName: typeof parsed.channelName === "string" ? parsed.channelName : "",
    login: typeof parsed.login === "string" ? parsed.login : "",
    broadcasterId: typeof parsed.broadcasterId === "string" ? parsed.broadcasterId : "",
    validatedAt: typeof parsed.validatedAt === "number" && Number.isFinite(parsed.validatedAt) ? parsed.validatedAt : 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
