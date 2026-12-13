import { useState } from "react";
import { buttonClass, Note } from "@/components/fields";
import { ApiError, api } from "@/lib/api";

const TESTS = [
  { kind: "subscribe", label: "測試新訂閱" },
  { kind: "resub", label: "測試續訂" },
  { kind: "gift", label: "測試贈訂" },
  { kind: "cheer", label: "測試小奇點" },
] as const;

export function TwitchAlertTests() {
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(kind: string) {
    setPending(kind);
    setNotice(null);
    setError(null);
    try {
      await api("/api/plugins/official.twitch-alerts/test", {
        method: "POST",
        body: JSON.stringify({ kind }),
      });
      setNotice("已送到疊層。這不是贊助，不會寫入帳本。");
    } catch (caught) {
      setError(caught instanceof ApiError ? "測試通知沒有送出。" : "測試通知沒有送出。");
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="s4n-stack">
      <h2 className="ts-header">測試通知</h2>
      <p className="ts-text is-description">只在疊層播放，不寫入贊助帳本，也不計入目標。</p>
      <div className="s4n-choices">
        {TESTS.map((item) => (
          <button
            key={item.kind}
            type="button"
            className={buttonClass({ tone: "accent", variant: "outlined", loading: pending === item.kind })}
            disabled={pending !== null}
            onClick={() => void send(item.kind)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {notice ? <Note>{notice}</Note> : null}
      {error ? <Note tone="danger">{error}</Note> : null}
    </section>
  );
}
