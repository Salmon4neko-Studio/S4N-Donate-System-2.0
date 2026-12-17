import { useState } from "react";
import { buttonClass, Note } from "@/components/fields";
import { sendTestTwitchAlert } from "@/lib/twitch-alert-test";
import { TWITCH_ALERT_TESTS, twitchAlertSentMessage, twitchAlertTestErrorMessage } from "@/lib/twitch-alert-preview";

export function TwitchAlertTests({
  placement = "settings",
  onCanvas = true,
}: {
  placement?: "settings" | "overlay";
  onCanvas?: boolean;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const overlay = placement === "overlay";

  async function send(kind: (typeof TWITCH_ALERT_TESTS)[number]["kind"], label: string) {
    setPending(kind);
    setNotice(null);
    setError(null);
    try {
      await sendTestTwitchAlert(kind);
      setNotice(overlay ? twitchAlertSentMessage(label, onCanvas) : "已送到疊層。這不是贊助，不會寫入帳本。");
    } catch (caught) {
      setError(twitchAlertTestErrorMessage(caught));
    } finally {
      setPending(null);
    }
  }

  const controls = (
    <>
      <div className="s4n-choices">
        {TWITCH_ALERT_TESTS.map((item) => (
          <button
            key={item.kind}
            type="button"
            className={buttonClass({
              tone: "accent",
              variant: "outlined",
              size: overlay ? "small" : "medium",
              loading: pending === item.kind,
            })}
            disabled={pending !== null}
            onClick={() => void send(item.kind, item.label)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {notice ? <Note>{notice}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
    </>
  );

  if (overlay) {
    return (
      <div className="ts-grid is-2-columns s4n-form-grid">
        <div className="column is-wide">
          <p className="ts-text is-label">測試 Twitch 通知</p>
          <p className="ts-text is-description">
            只在疊層播放，不寫入贊助帳本，也不計入目標。要先啟用 Twitch 訂閱提醒，提醒才會出現在畫布上。
          </p>
        </div>
        <div className="column is-wide s4n-fields">{controls}</div>
      </div>
    );
  }

  return (
    <section className="s4n-stack">
      <h2 className="ts-header">測試通知</h2>
      <p className="ts-text is-description">只在疊層播放，不寫入贊助帳本，也不計入目標。</p>
      {controls}
    </section>
  );
}
