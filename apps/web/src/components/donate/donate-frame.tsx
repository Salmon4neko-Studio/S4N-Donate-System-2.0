import type { ReactNode } from "react";
import { accentStyle, donateBackgroundStyle, donateDocumentTitle, safeHttps, type DonateLook } from "@/lib/donate-page";

export function DonateCanvas({
  look,
  variant,
  children,
}: {
  look: DonateLook;
  variant: "page" | "preview";
  children: ReactNode;
}) {
  const style = donateBackgroundStyle(look.background);
  const card = <DonateCard look={look}>{children}</DonateCard>;
  if (variant === "preview") {
    return (
      <aside className="s4n-donate-preview" style={style} data-background={look.background.kind} aria-label="即時預覽">
        <p className="s4n-donate-preview-tab">{donateDocumentTitle(look.siteName)}</p>
        {card}
      </aside>
    );
  }
  return (
    <main className="s4n-public" style={style} data-background={look.background.kind}>
      <div className="ts-container is-very-narrow">{card}</div>
    </main>
  );
}

function DonateCard({ look, children }: { look: DonateLook; children: ReactNode }) {
  return (
    <article className="ts-box is-raised s4n-sheet s4n-donate-card s4n-card s4n-rise">
      {look.bannerUrl ? <img className="s4n-donate-banner" src={look.bannerUrl} alt="頁首橫幅" /> : null}
      <div className="ts-content is-padded">
        <div className="s4n-donate-identity">
          {look.avatarUrl ? <img className="s4n-donate-avatar" src={look.avatarUrl} alt="頭像" /> : null}
          <div>
            <p className="s4n-kicker">贊助</p>
            <h1 className="ts-header is-huge">{look.title}</h1>
            {look.bio.trim() !== "" ? <p className="ts-text is-description s4n-lede s4n-donate-bio">{look.bio}</p> : null}
          </div>
        </div>
        {look.socialLinks.some((link) => safeHttps(link.url) !== null) ? (
          <ul className="s4n-donate-links">
            {look.socialLinks.map((link) => {
              const url = safeHttps(link.url);
              if (url === null) return null;
              return (
                <li key={`${link.platform}-${url}`}>
                  <a className="ts-button is-outlined is-small" href={url} target="_blank" rel="noopener noreferrer">
                    {link.label}
                    <span className="s4n-visually-hidden">（另開新分頁）</span>
                  </a>
                </li>
              );
            })}
          </ul>
        ) : null}
        <div className="s4n-sheet-body s4n-donate-accent" style={accentStyle(look.accentColor, look.accentText)}>
          {children}
        </div>
      </div>
    </article>
  );
}
