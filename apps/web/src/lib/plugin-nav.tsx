import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type PluginSummary } from "@/lib/api";

type Status = "loading" | "ready" | "error";

interface PluginNavState {
  status: Status;
  plugins: PluginSummary[];
  reload: () => Promise<void>;
}

const PluginNavContext = createContext<PluginNavState | null>(null);

export function PluginNavProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [plugins, setPlugins] = useState<PluginSummary[]>([]);

  const reload = useCallback((signal?: AbortSignal) => {
    return api<{ plugins: PluginSummary[] }>("/api/plugins", signal ? { signal } : undefined)
      .then((body) => {
        setPlugins(body.plugins);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setStatus((current) => (current === "ready" ? "ready" : "error"));
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, [reload]);

  const value = useMemo(
    () => ({
      status,
      plugins,
      reload: () => reload(),
    }),
    [plugins, reload, status],
  );

  return <PluginNavContext.Provider value={value}>{children}</PluginNavContext.Provider>;
}

export function usePluginNav(): PluginNavState {
  const value = useContext(PluginNavContext);
  if (value === null) throw new Error("plugin nav is missing");
  return value;
}

export const CHAT_SETTINGS_PATH = "/plugins/official.chat-overlay/settings";
export const PAYMENT_SETTINGS_PATH = "/plugins/payments";

/** Enabled plugins that still have their own settings page. */
export function pluginSettingsNavItems(plugins: readonly PluginSummary[]): PluginSummary[] {
  return plugins.filter(
    (plugin) =>
      plugin.enabled &&
      plugin.settingsNav &&
      plugin.paymentProvider === null &&
      !plugin.chatSource &&
      plugin.id !== "official.chat-overlay",
  );
}

/** The chat page stays in the sidebar when the overlay or any chat source is on. */
export function chatSettingsVisible(plugins: readonly PluginSummary[]): boolean {
  return plugins.some((plugin) => plugin.enabled && (plugin.id === "official.chat-overlay" || plugin.chatSource));
}

export function settingsDestination(plugin: PluginSummary): { to: string; label: string } {
  if (plugin.paymentProvider !== null) return { to: PAYMENT_SETTINGS_PATH, label: "前往金流設定" };
  if (plugin.chatSource) return { to: CHAT_SETTINGS_PATH, label: "設定" };
  return { to: `/plugins/${encodeURIComponent(plugin.id)}/settings`, label: "設定" };
}
