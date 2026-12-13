import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router";
import { PAYMENT_SETTINGS_PATH, chatSettingsVisible, pluginSettingsNavItems, usePluginNav } from "@/lib/plugin-nav";

export function PluginNavGroup() {
  const location = useLocation();
  const nav = usePluginNav();
  const onPluginRoute = location.pathname === "/plugins" || location.pathname.startsWith("/plugins/");
  const [open, setOpen] = useState(onPluginRoute);
  const items = pluginSettingsNavItems(nav.plugins);
  const showChat = chatSettingsVisible(nav.plugins);
  const chat = nav.plugins.find((plugin) => plugin.id === "official.chat-overlay");
  const parentActive = location.pathname === "/plugins";

  useEffect(() => {
    if (onPluginRoute) setOpen(true);
  }, [onPluginRoute]);

  return (
    <div className="s4n-nav-group">
      <div className={parentActive ? "item is-active s4n-nav-row" : "item s4n-nav-row"}>
        <NavLink to="/plugins" end className="s4n-nav-link">
          <span className="ts-icon is-puzzle-piece-icon" aria-hidden="true" />
          外掛
        </NavLink>
        <button
          type="button"
          className="s4n-nav-caret"
          aria-expanded={open}
          aria-controls="s4n-plugin-nav"
          aria-label={open ? "收合外掛" : "展開外掛"}
          onClick={() => setOpen((value) => !value)}
        >
          <span className={open ? "ts-icon is-angle-up-icon" : "ts-icon is-angle-down-icon"} aria-hidden="true" />
        </button>
      </div>
      {open ? (
        <div id="s4n-plugin-nav" className="s4n-nav-sub">
          <NavLink to={PAYMENT_SETTINGS_PATH} className={({ isActive }) => (isActive ? "item is-active" : "item")}>
            金流設定
          </NavLink>
          {showChat ? (
            <NavLink to="/plugins/official.chat-overlay/settings" className={({ isActive }) => (isActive ? "item is-active" : "item")}>
              {chat?.name ?? "聊天設定"}
            </NavLink>
          ) : null}
          {items.map((plugin) => (
            <NavLink
              key={plugin.id}
              to={`/plugins/${encodeURIComponent(plugin.id)}/settings`}
              className={({ isActive }) => (isActive ? "item is-active" : "item")}
            >
              {plugin.name}
            </NavLink>
          ))}
        </div>
      ) : null}
    </div>
  );
}
