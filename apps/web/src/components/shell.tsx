import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { buttonClass } from "@/components/fields";
import { PluginNavGroup } from "@/components/plugin-nav";
import { ThemeButton, useDashboardTheme } from "@/components/theme";
import { UpdateNotice, useCoreUpdate } from "@/components/update-notice";
import { useAuth } from "@/lib/auth";
import { PluginNavProvider } from "@/lib/plugin-nav";

const beforePlugins = [
  { to: "/", label: "概況", end: true, icon: "house" },
  { to: "/donations", label: "帳本", end: false, icon: "receipt" },
  { to: "/marketplace", label: "市集", end: false, icon: "store" },
];

const afterPlugins = [
  { to: "/overlay", label: "疊層", end: false, icon: "display" },
  { to: "/donate-page", label: "贊助頁", end: false, icon: "heart" },
];

export function Shell() {
  return (
    <PluginNavProvider>
      <ShellFrame />
    </PluginNavProvider>
  );
}

function ShellFrame() {
  const auth = useAuth();
  const navigate = useNavigate();
  const theme = useDashboardTheme();
  const update = useCoreUpdate();
  const email = auth.snapshot.status === "ready" ? auth.snapshot.email : "";
  const version = update?.current;

  return (
    <div className={theme.dark ? "s4n-dashboard ts-app-layout is-horizontal has-dark" : "s4n-dashboard ts-app-layout is-horizontal"}>
      <header className="cell s4n-side">
        <Link to="/" className="s4n-brand">
          <img className="s4n-seal" src="/logo.png" alt="S4N" />
          <span>
            <span className="ts-header is-big">S4N</span>
            <span className="ts-text is-description is-small">捐款系統 2.0</span>
          </span>
        </Link>
        <nav className="ts-app-sidebar is-accent" aria-label="主要">
          {beforePlugins.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => (isActive ? "item is-active" : "item")}
            >
              <span className={`ts-icon is-${link.icon}-icon`} aria-hidden="true" />
              {link.label}
            </NavLink>
          ))}
          <PluginNavGroup />
          {afterPlugins.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => (isActive ? "item is-active" : "item")}
            >
              <span className={`ts-icon is-${link.icon}-icon`} aria-hidden="true" />
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="s4n-side-foot">
          <p className="s4n-side-copy ts-text is-description is-small">目前登入帳號</p>
          {email ? (
            <p className="s4n-side-copy s4n-side-email ts-text is-small" title={email}>
              {email}
            </p>
          ) : null}
          <ThemeButton dark={theme.dark} onToggle={theme.toggle} />
          <button
            type="button"
            className={buttonClass({ variant: "ghost", size: "small", icon: "start" })}
            onClick={() => {
              void auth.logout().then(() => navigate("/login"));
            }}
          >
            <span className="ts-icon is-right-from-bracket-icon" aria-hidden="true" />
            登出
          </button>
          <footer className="s4n-side-copy s4n-side-project">
            <p>S4N Donate System 2.0{version ? ` · v${version}` : ""}</p>
            <p>© Salmon4neko Studio</p>
            <p className="s4n-side-links">
              <a href="https://github.com/Salmon4neko-Studio/S4N-Donate-System-2.0" target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
              <a href="https://docs.donate-system.salmon4neko.com" target="_blank" rel="noopener noreferrer">
                文件
              </a>
            </p>
          </footer>
        </div>
      </header>
      <main className="cell is-fluid s4n-main">
        <div className="ts-container is-padded s4n-rise">
          <UpdateNotice update={update} />
          <Outlet />
        </div>
      </main>
    </div>
  );
}
