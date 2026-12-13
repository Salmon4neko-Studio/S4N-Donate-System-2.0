import { useState } from "react";
import { Link } from "react-router";
import { buttonClass, Note } from "@/components/fields";
import { api, type PluginSummary } from "@/lib/api";
import { settingsDestination, usePluginNav } from "@/lib/plugin-nav";

const kindLabel: Record<string, string> = {
  overlay: "疊層",
  dashboard: "儀表板",
  connector: "連接器",
  payment: "付款",
  processor: "處理器",
};

export function PluginCard({
  plugin,
  onUpdate,
  onPin,
  onUninstall,
  busy,
}: {
  plugin: PluginSummary;
  onUpdate?: () => void;
  onPin?: () => void;
  onUninstall?: () => void;
  busy?: boolean;
}) {
  const nav = usePluginNav();
  const [enabled, setEnabled] = useState(plugin.enabled);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const settings = settingsDestination(plugin);

  async function toggle() {
    setPending(true);
    setNotice(null);
    try {
      const body = await api<{ enabled: boolean }>(`/api/plugins/${plugin.id}/enabled`, {
        method: "PUT",
        body: JSON.stringify({ enabled: !enabled }),
      });
      setEnabled(body.enabled);
      await nav.reload();
    } catch {
      setNotice("啟用狀態沒有更新。");
    } finally {
      setPending(false);
    }
  }

  return (
    <article className="ts-box is-raised s4n-card" id={`plugin-${plugin.id}`}>
      <div className="ts-content is-padded s4n-stack">
        <div className="s4n-split">
          <h2 className="ts-header is-large">{plugin.name}</h2>
          <code className="ts-text is-code">{plugin.id}</code>
        </div>
        <p className="ts-text is-description">{plugin.description ?? "沒有說明。"}</p>
        <div className="ts-wrap is-middle-aligned">
          {plugin.kind.map((kind) => (
            <span key={kind} className={kind === "payment" ? "ts-badge is-accent" : "ts-badge is-secondary"}>
              {kindLabel[kind] ?? kind}
            </span>
          ))}
          <span className="ts-badge is-outlined">{enabled ? "啟用中" : "已停用"}</span>
          {plugin.official ? <span className="ts-badge is-outlined">官方</span> : null}
        </div>
        <div className="s4n-choices">
          <button
            type="button"
            className={buttonClass({
              tone: enabled ? "neutral" : "accent",
              variant: enabled ? "outlined" : "solid",
              icon: "start",
              loading: pending,
            })}
            disabled={pending}
            onClick={() => void toggle()}
            aria-pressed={enabled}
          >
            <span className={enabled ? "ts-icon is-pause-icon" : "ts-icon is-play-icon"} aria-hidden="true" />
            {pending ? "處理中…" : enabled ? "停用" : "啟用"}
          </button>
          {plugin.updateAvailable && onUpdate ? (
            <button type="button" className={buttonClass({ tone: "accent", icon: "start" })} disabled={busy} onClick={onUpdate}>
              <span className="ts-icon is-rotate-icon" aria-hidden="true" />
              更新到 {plugin.latestVersion}
            </button>
          ) : null}
          {onPin ? (
            <button type="button" className={buttonClass({ variant: "outlined", size: "small" })} disabled={busy} onClick={onPin}>
              {plugin.pinned ? "取消釘選" : "釘選此版本"}
            </button>
          ) : null}
          <Link to={settings.to} className={buttonClass({ variant: "outlined", size: "small" })}>
            {settings.label}
          </Link>
          {onUninstall ? (
            <button type="button" className={buttonClass({ variant: "outlined", size: "small" })} disabled={busy} onClick={onUninstall}>
              移除
            </button>
          ) : null}
        </div>
        <p className="ts-text is-description is-small">
          安裝版本 {plugin.version}
          {plugin.latestVersion !== plugin.version ? ` · 市集 ${plugin.latestVersion}` : ""}
          {plugin.pinned ? " · 已釘選" : ""}
          {plugin.author ? ` · ${plugin.author}` : ""}
        </p>
        {plugin.updateAvailable ? <span className="ts-badge is-warning">有更新</span> : null}
        {plugin.paymentProvider !== null ? (
          <p className="ts-text is-description">商店代號、HashKey、HashIV 與環境在金流設定，同一家付款方式共用一組。</p>
        ) : null}
        {notice ? <Note tone="danger">{notice}</Note> : null}
      </div>
    </article>
  );
}
