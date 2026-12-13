import { useCallback, useEffect, useState } from "react";
import { Note } from "@/components/fields";
import { api, type CoreUpdate } from "@/lib/api";

const DISMISS_KEY = "s4n-dismissed-release";

export function useCoreUpdate(): CoreUpdate | null {
  const [update, setUpdate] = useState<CoreUpdate | null>(null);
  const load = useCallback(() => {
    api<CoreUpdate>("/api/system/update")
      .then(setUpdate)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const onRefresh = () => load();
    window.addEventListener("s4n-update-refresh", onRefresh);
    return () => window.removeEventListener("s4n-update-refresh", onRefresh);
  }, [load]);

  return update;
}

export function UpdateNotice({ update }: { update: CoreUpdate | null }) {
  const [dismissed, setDismissed] = useState<string | null>(() => {
    try {
      return localStorage.getItem(DISMISS_KEY);
    } catch {
      return null;
    }
  });
  if (update === null || update.latest === null || update.htmlUrl === null) return null;
  if (dismissed === update.latest) return null;

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, update?.latest ?? "");
    } catch {
      // The notice stays gone for this view.
    }
    setDismissed(update?.latest ?? "");
  }

  return (
    <Note>
      系統有新版本 v{update.latest}。
      <a href={update.htmlUrl} className="ts-text is-link" target="_blank" rel="noopener noreferrer">
        發行說明
      </a>
      請在 Coolify 重新部署。
      <button type="button" className="ts-text is-link" onClick={dismiss}>
        關閉
      </button>
    </Note>
  );
}
