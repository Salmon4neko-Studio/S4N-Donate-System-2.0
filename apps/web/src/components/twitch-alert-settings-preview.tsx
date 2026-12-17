import { useState, type CSSProperties } from "react";
import { alertEnabled, parseTwitchAlertAppearance, renderTwitchAlertCopy } from "s4n-donate-system-2.0-plugin-twitch-alerts";
import { buttonClass, choiceClass } from "@/components/fields";
import {
  draftsToTwitchSettings,
  twitchPreviewAlert,
  twitchPreviewHold,
  twitchPreviewKind,
  twitchPreviewLead,
  twitchPreviewPaused,
  TWITCH_PREVIEW_KINDS,
  type TwitchPreviewKind,
} from "@/lib/twitch-alert-preview";
import "s4n-donate-system-2.0-plugin-alerts/motion.css";

export function TwitchAlertSettingsPreview({ drafts }: { drafts: Record<string, string> }) {
  const [kind, setKind] = useState<TwitchPreviewKind>("subscribe");
  const [play, setPlay] = useState(0);
  const appearance = parseTwitchAlertAppearance(draftsToTwitchSettings(drafts));
  const alert = twitchPreviewAlert(kind);
  const copy = renderTwitchAlertCopy(alert, appearance);
  const enabled = alertEnabled(kind, appearance);
  const current = twitchPreviewKind(kind);
  const empty = copy.title === "" && copy.body === "";
  const style = {
    "--s4n-alert-primary": appearance.primaryColor,
    "--s4n-alert-secondary": appearance.secondaryColor,
    "--s4n-alert-title": appearance.titleColor,
    "--s4n-alert-body": appearance.bodyColor,
  } as CSSProperties;

  return (
    <aside className="s4n-alert-preview" aria-label="提醒預覽">
      <p className="ts-text is-label">即時預覽</p>
      <p className="ts-text is-description">{twitchPreviewLead(kind, appearance.minBits)}</p>
      <div className="s4n-choices" role="group" aria-label="通知類型">
        {TWITCH_PREVIEW_KINDS.map((item) => (
          <button
            key={item.kind}
            type="button"
            className={choiceClass(kind === item.kind, "small")}
            aria-pressed={kind === item.kind}
            onClick={() => setKind(item.kind)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {enabled ? null : <p className="ts-text is-description">{twitchPreviewPaused(current.label)}</p>}
      {empty ? (
        <p className="ts-text is-description">這個範本目前沒有文字，疊層不會跳出卡片。</p>
      ) : (
        <article
          key={`${play}-${kind}-${appearance.enterAnimation}`}
          className={`s4n-alert-card s4n-enter-${appearance.enterAnimation}`}
          style={style}
          aria-live="polite"
        >
          <p className="s4n-alert-kicker">{current.kicker}</p>
          {copy.title ? <h2 className="s4n-alert-title">{copy.title}</h2> : null}
          {copy.body ? <p className="s4n-alert-body">{copy.body}</p> : null}
        </article>
      )}
      <p className="ts-text is-description">{twitchPreviewHold(appearance.durationMs, appearance.exitAnimation)}</p>
      <button type="button" className={buttonClass({ variant: "outlined", size: "small" })} onClick={() => setPlay((current) => current + 1)}>
        再播一次進場
      </button>
    </aside>
  );
}
