import { useEffect, useState, type FormEvent } from "react";
import { buttonClass, Field, Hint, Note, TextInput } from "@/components/fields";
import { ApiError, api } from "@/lib/api";

interface TwitchAppState {
  clientId: boolean;
  clientSecret: boolean;
  redirectUri: string;
}

export function TwitchAppCredentials() {
  const [state, setState] = useState<TwitchAppState | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<TwitchAppState>("/api/platform-providers/twitch", { signal: controller.signal })
      .then((body) => setState(body))
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setError("Twitch 應用程式設定沒有載入。");
      });
    return () => controller.abort();
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setNotice(null);
    setError(null);
    const values: Record<string, string> = {};
    if (clientId.trim() !== "") values.clientId = clientId.trim();
    if (clientSecret.trim() !== "") values.clientSecret = clientSecret.trim();
    if (Object.keys(values).length === 0) {
      setPending(false);
      setNotice("留空表示不變更。");
      return;
    }
    try {
      const body = await api<TwitchAppState>("/api/platform-providers/twitch", {
        method: "PUT",
        body: JSON.stringify(values),
      });
      setState(body);
      setClientId("");
      setClientSecret("");
      setNotice("已儲存。內容不會再顯示。");
    } catch (caught) {
      setError(caught instanceof ApiError ? "沒有儲存。" : "沒有儲存。");
    } finally {
      setPending(false);
    }
  }

  async function copy() {
    if (state === null) return;
    try {
      await navigator.clipboard.writeText(state.redirectUri);
      setCopied(true);
    } catch {
      setCopied(false);
      setError("瀏覽器沒有允許複製，請自行選取網址。");
    }
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="s4n-fields">
      <p className="ts-text is-description">
        到 Twitch 開發者主控台建立應用程式，OAuth 重新導向網址貼上下面這一行。Client ID 與 Client Secret 存在這裡，聊天徽章和訂閱提醒共用同一組，畫面只顯示已設定或未設定。
      </p>
      {state ? (
        <Field
          id="twitch-redirect-uri"
          label="OAuth 重新導向網址"
          extra={
            <button type="button" className={buttonClass({ variant: "outlined", size: "small" })} onClick={() => void copy()}>
              {copied ? "已複製" : "複製"}
            </button>
          }
        >
          <TextInput id="twitch-redirect-uri" readOnly value={state.redirectUri} />
        </Field>
      ) : null}
      <Field
        id="twitch-client-id"
        label="Twitch Client ID"
        extra={<span className="ts-badge is-outlined">{state?.clientId ? "已設定" : "未設定"}</span>}
        hint={<Hint>會加密儲存，畫面只顯示已設定或未設定。</Hint>}
      >
        <TextInput
          id="twitch-client-id"
          type="password"
          autoComplete="off"
          value={clientId}
          placeholder={state?.clientId ? "已設定，留空表示不變更" : "未設定"}
          onChange={(event) => setClientId(event.target.value)}
        />
      </Field>
      <Field
        id="twitch-client-secret"
        label="Twitch Client Secret"
        extra={<span className="ts-badge is-outlined">{state?.clientSecret ? "已設定" : "未設定"}</span>}
        hint={<Hint>會加密儲存，畫面只顯示已設定或未設定。</Hint>}
      >
        <TextInput
          id="twitch-client-secret"
          type="password"
          autoComplete="off"
          value={clientSecret}
          placeholder={state?.clientSecret ? "已設定，留空表示不變更" : "未設定"}
          onChange={(event) => setClientSecret(event.target.value)}
        />
      </Field>
      <div className="s4n-choices">
        <button type="submit" className={buttonClass({ tone: "accent", loading: pending })} disabled={pending}>
          {pending ? "儲存中…" : "儲存 Twitch 應用程式"}
        </button>
      </div>
      {notice ? <Note>{notice}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
    </form>
  );
}
