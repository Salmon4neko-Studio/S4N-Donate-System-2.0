import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { AccountConnect } from "@/components/account-connect";
import { AlertSettingsPreview } from "@/components/alert-settings-preview";
import { TwitchAlertSettingsPreview } from "@/components/twitch-alert-settings-preview";
import { AlertSoundSettings } from "@/components/alert-sound-settings";
import { TwitchAlertTests } from "@/components/twitch-alert-tests";
import { TwitchAppCredentials } from "@/components/twitch-app-credentials";
import { buttonClass, Note } from "@/components/fields";
import { GoalSettingsPreview } from "@/components/goal-settings-preview";
import { UninstallDialog } from "@/components/marketplace-dialogs";
import { PluginSettingsForm } from "@/components/plugin-settings-form";
import { TickerSettingsPreview } from "@/components/ticker-settings-preview";
import { ApiError, api } from "@/lib/api";
import { marketplaceError } from "@/lib/marketplace";
import { CHAT_SETTINGS_PATH, PAYMENT_SETTINGS_PATH, usePluginNav } from "@/lib/plugin-nav";
import { ChatSettingsPage } from "@/pages/chat-settings";

export function PluginSettingsPage() {
  const params = useParams();
  const pluginId = params.pluginId ?? "";
  const nav = usePluginNav();
  const navigate = useNavigate();
  const plugin = nav.plugins.find((item) => item.id === pluginId);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const alerts = plugin?.id === "official.alerts";
  const twitchAlerts = plugin?.id === "official.twitch-alerts";
  const goals = plugin?.id === "official.goals";
  const ticker = plugin?.id === "official.ticker";
  const wide = alerts || twitchAlerts || goals || ticker;
  const secrets = plugin?.settingsFields.some((field) => field.secret) === true;

  if (plugin?.paymentProvider) return <Navigate to={PAYMENT_SETTINGS_PATH} replace />;
  if (plugin?.chatSource) return <Navigate to={CHAT_SETTINGS_PATH} replace />;
  if (pluginId === "official.chat-overlay") return <ChatSettingsPage />;

  async function uninstall(keepData: boolean) {
    if (plugin === undefined) return;
    setPending(true);
    setNotice(null);
    try {
      await api(`/api/marketplace/${plugin.id}/uninstall`, {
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
        <h1 className="ts-header is-huge">{plugin?.name ?? "外掛設定"}</h1>
        {plugin?.description ? <p className="ts-text is-description s4n-lede">{plugin.description}</p> : null}
      </header>

      {nav.status === "loading" ? <p className="ts-text is-description">正在讀取外掛…</p> : null}
      {nav.status === "error" ? <Note tone="danger">讀不到外掛。</Note> : null}
      {notice ? <Note tone="danger">{notice}</Note> : null}
      {nav.status === "ready" && plugin === undefined ? (
        <Note>
          沒有這個外掛。{" "}
          <Link to="/plugins" className="ts-text is-link">
            回到外掛
          </Link>
        </Note>
      ) : null}
      {plugin ? (
        <section className={wide ? "ts-box is-raised" : "ts-box is-raised s4n-card"}>
          <div className={`ts-content is-padded ${wide ? "s4n-alert-settings" : ""}`}>
            <div className="s4n-stack">
              {plugin.enabled ? null : <Note>這個外掛目前停用。可以先改設定，再到外掛頁啟用。</Note>}
              {plugin.settingsFields.some((field) => !field.secret) ? (
                <PluginSettingsForm pluginId={plugin.id} scope="public" onDraft={wide ? setDrafts : undefined} />
              ) : (
                <p className="ts-text is-description">這個外掛沒有一般設定。</p>
              )}
              {alerts ? <AlertSoundSettings /> : null}
              {twitchAlerts ? <AlertSoundSettings pluginId="official.twitch-alerts" /> : null}
              {twitchAlerts ? <TwitchAlertTests /> : null}
              {secrets ? (
                <section className="s4n-stack">
                  <h2 className="ts-header">進階設定</h2>
                  <PluginSettingsForm pluginId={plugin.id} scope="secret" />
                </section>
              ) : null}
              {twitchAlerts ? (
                <section className="s4n-stack">
                  <h2 className="ts-header">進階設定</h2>
                  <TwitchAppCredentials />
                  <AccountConnect provider="twitch" showRedirect={false} />
                </section>
              ) : null}
              <div className="s4n-choices">
                <button type="button" className={`${buttonClass({ icon: "start" })} is-negative`} onClick={() => setRemoving(true)}>
                  <span className="ts-icon is-trash-icon" aria-hidden="true" />
                  移除外掛
                </button>
              </div>
            </div>
            {alerts ? <AlertSettingsPreview drafts={drafts} /> : null}
            {twitchAlerts ? <TwitchAlertSettingsPreview drafts={drafts} /> : null}
            {goals ? <GoalSettingsPreview drafts={drafts} /> : null}
            {ticker ? <TickerSettingsPreview drafts={drafts} /> : null}
          </div>
        </section>
      ) : null}
      {plugin && removing ? (
        <UninstallDialog
          open
          name={plugin.name}
          pending={pending}
          onClose={() => setRemoving(false)}
          onConfirm={(keepData) => void uninstall(keepData)}
        />
      ) : null}
    </div>
  );
}
