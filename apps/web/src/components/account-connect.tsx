import { useEffect, useState } from "react";
import { buttonClass, Field, Note, TextInput } from "@/components/fields";
import { ApiError, api } from "@/lib/api";
import { oauthPhaseLabel, TWITCH_STATUS_POLL_MS, twitchStatusShouldPoll } from "@/lib/oauth-status";

type Provider = "youtube" | "twitch";

interface ConnectStatus {
  linked: boolean;
  channelName: string | null;
  phase: string;
  redirectUri: string;
  login?: string | null;
}

export function AccountConnect({ provider, showRedirect = true }: { provider: Provider; showRedirect?: boolean }) {
  const [status, setStatus] = useState<ConnectStatus | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const youtube = provider === "youtube";

  async function load(signal?: AbortSignal) {
    const body = await api<ConnectStatus>(`/api/oauth/${provider}/status`, signal ? { signal } : undefined);
    setStatus(body);
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch((caught: unknown) => {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setError("連線狀態沒有載入。");
    });
    return () => controller.abort();
  }, [provider]);

  useEffect(() => {
    if (!twitchStatusShouldPoll(provider, status?.phase, 0)) return;
    let completed = 0;
    let stopped = false;
    const timer = window.setInterval(() => {
      if (!twitchStatusShouldPoll(provider, "connecting", completed)) {
        window.clearInterval(timer);
        return;
      }
      completed += 1;
      void api<ConnectStatus>("/api/oauth/twitch/status")
        .then((body) => {
          if (!stopped) setStatus(body);
        })
        .catch(() => undefined);
    }, TWITCH_STATUS_POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [provider, status?.phase]);

  async function copy() {
    if (status === null) return;
    try {
      await navigator.clipboard.writeText(status.redirectUri);
      setCopied(true);
    } catch {
      setError("瀏覽器沒有允許複製，請自行選取網址。");
    }
  }

  async function start() {
    setPending(true);
    setError(null);
    try {
      const body = await api<{ url: string }>(`/api/oauth/${provider}/start`, { method: "POST", body: "{}" });
      window.location.assign(body.url);
    } catch (caught) {
      setPending(false);
      setError(caught instanceof ApiError && caught.body && JSON.stringify(caught.body).includes("client_unconfigured") ? "請先儲存用戶端 ID 與密鑰。" : "沒有開始連結。");
    }
  }

  async function disconnect() {
    setPending(true);
    setError(null);
    try {
      await api(`/api/oauth/${provider}/disconnect`, { method: "POST", body: "{}" });
      await load();
    } catch {
      setError("沒有中斷連結。");
    } finally {
      setPending(false);
    }
  }

  const phase = status === null ? "" : oauthPhaseLabel(status.phase);

  return (
    <div className="s4n-stack">
      <p className="ts-text is-description">
        {youtube
          ? "在 Google Cloud 啟用 YouTube Data API v3，同意畫面選外部，用戶端類型選網頁應用程式，把下面的重新導向 URI 加進去。範圍只要 YouTube 唯讀。"
          : "Twitch 應用程式的 OAuth 重新導向網址貼上下面這一行。授權範圍是 channel:read:subscriptions 與 bits:read。權杖只留在伺服器。"}
      </p>
      {status && showRedirect ? (
        <Field
          id={`${provider}-redirect-uri`}
          label="重新導向 URI"
          extra={
            <button type="button" className={buttonClass({ variant: "outlined", size: "small" })} onClick={() => void copy()}>
              {copied ? "已複製" : "複製"}
            </button>
          }
        >
          <TextInput id={`${provider}-redirect-uri`} readOnly value={status.redirectUri} />
        </Field>
      ) : null}
      <p className="ts-text">
        狀態：{phase}
        {status?.linked && status.channelName ? ` · ${status.channelName}` : ""}
      </p>
      <div className="s4n-choices">
        <button type="button" className={buttonClass({ tone: "accent", loading: pending })} disabled={pending} onClick={() => void start()}>
          {youtube ? "連結 YouTube 帳號" : "連結 Twitch 帳號"}
        </button>
        {status?.linked ? (
          <button type="button" className={buttonClass({ variant: "outlined" })} disabled={pending} onClick={() => void disconnect()}>
            中斷連結
          </button>
        ) : null}
      </div>
      {error ? <Note tone="danger">{error}</Note> : null}
    </div>
  );
}
