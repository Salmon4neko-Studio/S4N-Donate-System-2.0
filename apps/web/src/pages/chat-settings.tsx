import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { buttonClass, Note } from "@/components/fields";
import { UninstallDialog } from "@/components/marketplace-dialogs";
import { AccountConnect } from "@/components/account-connect";
import { PluginSettingsForm } from "@/components/plugin-settings-form";
import { TwitchAppCredentials } from "@/components/twitch-app-credentials";
import { ApiError, api, type PluginSummary } from "@/lib/api";
import { marketplaceError } from "@/lib/marketplace";
import { usePluginNav } from "@/lib/plugin-nav";

export function ChatSettingsPage() {
  const nav = usePluginNav();
  const navigate = useNavigate();
  const overlay = nav.plugins.find((plugin) => plugin.id === "official.chat-overlay");
  const sources = nav.plugins.filter((plugin) => plugin.chatSource);
  const [removing, setRemoving] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function uninstall(keepData: boolean) {
    if (overlay === undefined) return;
    setPending(true);
    setNotice(null);
    try {
      await api(`/api/marketplace/${overlay.id}/uninstall`, {
        method: "POST",
        body: JSON.stringify({ keepData }),
      });
      await nav.reload();
      navigate("/plugins");
    } catch (error: unknown) {
      setNotice(error instanceof ApiError ? marketplaceError(error.body, "沒有移除。") : "沒有移除。");
      setPending(false);
    }
  }

  return (
    <div className="s4n-stack is-loose">
      <header className="s4n-intro">
        <p className="s4n-kicker">外掛設定</p>
        <h1 className="ts-header is-huge">{overlay?.name ?? "聊天設定"}</h1>
        <p className="ts-text is-description s4n-lede">
          上面是聊天疊層的顯示。下面是每個已安裝的聊天室來源，公開欄位在前，加密欄位在進階設定。
        </p>
      </header>
      {nav.status === "loading" ? <p className="ts-text is-description">正在讀取外掛…</p> : null}
      {nav.status === "error" ? <Note tone="danger">讀不到外掛。</Note> : null}
      {notice ? <Note tone="danger">{notice}</Note> : null}
      {nav.status === "ready" && overlay === undefined && sources.length === 0 ? (
        <Note>
          沒有聊天外掛。{" "}
          <Link to="/plugins" className="ts-text is-link">
            回到外掛
          </Link>
        </Note>
      ) : null}
      {overlay ? <PluginSettingsBlock plugin={overlay} /> : null}
      {sources.map((plugin) => (
        <PluginSettingsBlock key={plugin.id} plugin={plugin} />
      ))}
      {overlay ? (
        <div className="s4n-choices">
          <button type="button" className={`${buttonClass({ icon: "start" })} is-negative`} onClick={() => setRemoving(true)}>
            <span className="ts-icon is-trash-icon" aria-hidden="true" />
            移除外掛
          </button>
        </div>
      ) : null}
      {overlay && removing ? (
        <UninstallDialog
          open
          name={overlay.name}
          pending={pending}
          onClose={() => setRemoving(false)}
          onConfirm={(keepData) => void uninstall(keepData)}
        />
      ) : null}
    </div>
  );
}

function PluginSettingsBlock({ plugin }: { plugin: PluginSummary }) {
  const secrets = plugin.settingsFields.some((field) => field.secret);
  const publics = plugin.settingsFields.some((field) => !field.secret);
  const youtube = plugin.id === "official.youtube-chat";
  const twitch = plugin.id === "official.twitch-chat";
  const advanced = secrets || youtube || twitch;
  return (
    <section className="ts-box is-raised s4n-card">
      <div className="ts-content is-padded s4n-stack">
        <h2 className="ts-header is-large">{plugin.name}</h2>
        {plugin.description ? <p className="ts-text is-description">{plugin.description}</p> : null}
        {plugin.enabled ? null : <Note>這個外掛目前停用。可以先改設定，再到外掛頁啟用。</Note>}
        {publics ? <PluginSettingsForm pluginId={plugin.id} scope="public" /> : null}
        {advanced ? (
          <section className="s4n-stack">
            <h3 className="ts-header">進階設定</h3>
            {twitch ? <TwitchAppCredentials /> : null}
            {secrets ? <PluginSettingsForm pluginId={plugin.id} scope="secret" /> : null}
            {youtube ? <AccountConnect provider="youtube" /> : null}
          </section>
        ) : null}
      </div>
    </section>
  );
}
