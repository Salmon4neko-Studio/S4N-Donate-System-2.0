import { useEffect, useState, type FormEvent } from "react";
import { buttonClass, Field, Hint, Note, TextInput } from "@/components/fields";
import { ApiError, api, type PaymentProviderState } from "@/lib/api";
import { usePluginNav } from "@/lib/plugin-nav";

const credentialFields = [
  { key: "merchantId", label: "商店代號" },
  { key: "hashKey", label: "HashKey" },
  { key: "hashIv", label: "HashIV" },
] as const;

export function PaymentSettingsPage() {
  const nav = usePluginNav();
  const [providers, setProviders] = useState<PaymentProviderState[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  function load(signal?: AbortSignal) {
    return api<{ providers: PaymentProviderState[] }>("/api/payment-providers", signal ? { signal } : undefined)
      .then((body) => {
        setProviders(body.providers);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        setError("讀不到金流設定。");
      });
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, []);

  async function toggle(pluginId: string, enabled: boolean) {
    setBusyId(pluginId);
    setError(null);
    try {
      await api(`/api/plugins/${pluginId}/enabled`, {
        method: "PUT",
        body: JSON.stringify({ enabled }),
      });
      await Promise.all([load(), nav.reload()]);
    } catch (caught: unknown) {
      setError(caught instanceof ApiError && caught.status === 409 ? "這個付款方式還沒安裝。" : "啟用狀態沒有更新。");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="s4n-stack is-loose">
      <header className="s4n-intro">
        <p className="s4n-kicker">外掛</p>
        <h1 className="ts-header is-huge">金流設定</h1>
        <p className="ts-text is-description s4n-lede">
          綠界與歐付寶各自共用一組商店代號、HashKey 與 HashIV。加密欄位會加密儲存，畫面只顯示已設定或未設定。至少啟用一種付款方式後才會出現欄位。
        </p>
      </header>
      {error ? <Note tone="danger">{error}</Note> : null}
      {providers === null && error === null ? <p className="ts-text is-description">正在讀取金流設定…</p> : null}
      {providers?.map((provider) => (
        <ProviderSection
          key={provider.id}
          provider={provider}
          busyId={busyId}
          onToggle={(id, enabled) => void toggle(id, enabled)}
          onSaved={() => void load()}
        />
      ))}
    </div>
  );
}

function ProviderSection({
  provider,
  busyId,
  onToggle,
  onSaved,
}: {
  provider: PaymentProviderState;
  busyId: string | null;
  onToggle: (id: string, enabled: boolean) => void;
  onSaved: () => void;
}) {
  const active = provider.methods.some((method) => method.enabled);
  return (
    <section className="ts-box is-raised s4n-card">
      <div className="ts-content is-padded s4n-stack">
        <h2 className="ts-header is-large">{provider.name}</h2>
        <div className="s4n-choices">
          {provider.methods.map((method) => (
            <button
              key={method.id}
              type="button"
              className={buttonClass({
                tone: method.enabled ? "neutral" : "accent",
                variant: method.enabled ? "outlined" : "solid",
                size: "small",
                loading: busyId === method.id,
              })}
              disabled={busyId === method.id || !method.installed}
              aria-pressed={method.enabled}
              onClick={() => onToggle(method.id, !method.enabled)}
            >
              {method.label}
              {method.enabled ? " · 啟用中" : " · 已停用"}
            </button>
          ))}
        </div>
        {active ? <CredentialForm provider={provider} onSaved={onSaved} /> : <p className="ts-text is-description">啟用至少一種付款方式後，才能填這一家的商店代號與金鑰。</p>}
      </div>
    </section>
  );
}

function CredentialForm({ provider, onSaved }: { provider: PaymentProviderState; onSaved: () => void }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({ environment: provider.environment ?? "" });
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDrafts((current) => ({ ...current, environment: provider.environment ?? "" }));
  }, [provider.environment, provider.credentials.merchantId, provider.credentials.hashKey, provider.credentials.hashIv]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setSaved(false);
    setError(null);
    const body: Record<string, string> = {};
    for (const field of credentialFields) {
      const value = drafts[field.key]?.trim() ?? "";
      if (value !== "") body[field.key] = value;
    }
    if (drafts.environment === "stage" || drafts.environment === "production") body.environment = drafts.environment;
    if (Object.keys(body).length === 0) {
      setError("沒有要儲存的欄位。");
      setPending(false);
      return;
    }
    try {
      await api(`/api/payment-providers/${provider.id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      setDrafts({ environment: body.environment ?? provider.environment ?? "" });
      setSaved(true);
      onSaved();
    } catch (caught: unknown) {
      setError(caught instanceof ApiError && caught.status === 422 ? "還有欄位不完整，或格式不對。" : "設定沒有儲存。");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="s4n-fields">
      {credentialFields.map((field) => {
        const configured = provider.credentials[field.key];
        return (
          <Field
            key={field.key}
            id={`${provider.id}-${field.key}`}
            label={field.label}
            extra={<span className="ts-badge is-outlined">{configured ? "已設定" : "未設定"}</span>}
            hint={<Hint>會加密儲存，畫面只顯示已設定或未設定。</Hint>}
          >
            <TextInput
              id={`${provider.id}-${field.key}`}
              type="password"
              autoComplete="off"
              placeholder={configured ? "已設定，留空表示不變更" : "未設定"}
              value={drafts[field.key] ?? ""}
              onChange={(event) => setDrafts((current) => ({ ...current, [field.key]: event.target.value }))}
            />
          </Field>
        );
      })}
      <Field id={`${provider.id}-environment`} label="環境" hint={<Hint>測試站不會正式請款。正式站才會收款。同一家的付款方式共用這個環境。</Hint>}>
        <div className="ts-select is-fluid">
          <select
            id={`${provider.id}-environment`}
            value={drafts.environment ?? ""}
            onChange={(event) => setDrafts((current) => ({ ...current, environment: event.target.value }))}
          >
            <option value="">請選擇</option>
            <option value="stage">測試站</option>
            <option value="production">正式站</option>
          </select>
        </div>
      </Field>
      <div className="s4n-choices">
        <button type="submit" className={buttonClass({ tone: "accent", icon: "start", loading: pending })} disabled={pending}>
          <span className="ts-icon is-check-icon" aria-hidden="true" />
          {pending ? "儲存中…" : "儲存設定"}
        </button>
        {saved ? <p className="ts-text">已儲存。內容不會再顯示。</p> : null}
        {error ? <Note tone="danger">{error}</Note> : null}
      </div>
    </form>
  );
}
