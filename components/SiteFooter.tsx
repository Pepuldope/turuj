"use client";

import { CONTACT_EMAIL, FACEBOOK_URL, INSTAGRAM_URL, TESTER_FORM_URL } from "@/lib/site";
import { useAccount } from "@/lib/account";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { useNativeApp } from "@/lib/nativeApp";
import { UiIcon } from "@/components/UiIcon";
import { SeasonScene } from "@/components/SeasonScene";
import { seasonOf } from "@/lib/season";
import type { UiIconName } from "@/lib/uiIcons";

type FooterLink = { href: string; label: string; icon: UiIconName; external?: true; event?: string; skOnly?: true };

/** Four short groups, so a new link (e.g. "Získať aplikáciu") just joins one. */
// `cls`: place in the three-column layout. "O projekte" (the long one) fills the third column, so "Pridajte sa"
// sits under "Kontakt" instead of starting a fourth row under everything.
const GROUPS: { title: string; links: FooterLink[]; cls?: string }[] = [
  {
    title: "Výlety",
    links: [
      { href: "/vylety-z", label: "Výlety z miest", icon: "peak" },
      // Hubs have no English copy (C250).
      { href: "/vylety", label: "Výlety podľa pohoria", icon: "map", skOnly: true },
      { href: "/aplikacia", label: "Získať appku", icon: "phone" },
      { href: "/zdroje", label: "Zdroje", icon: "book" },
    ],
  },
  {
    title: "Kontakt",
    links: [
      { href: "/napiste-nam", label: "Napíšte nám", icon: "chat" },
      { href: "/nahlasit-chybu", label: "Nahlásiť chybu", icon: "flag" },
    ],
  },
  {
    title: "O projekte",
    cls: "@md:col-start-3 @md:row-span-2 @md:row-start-1",
    links: [
      { href: "/ako-to-funguje", label: "Ako to funguje", icon: "help" },
      { href: "/caste-otazky", label: "Časté otázky", icon: "list" },
      { href: "/o-nas", label: "O nás", icon: "person" },
      { href: "/sukromie", label: "Súkromie", icon: "lock" },
      { href: "/pristupnost", label: "Prístupnosť", icon: "access" },
      { href: "/podmienky", label: "Podmienky", icon: "doc" },
      { href: "/upozornenie", label: "Upozornenie", icon: "warn" },
      { href: "/uzavery", label: "Uzávery", icon: "barrier" },
    ],
  },
  {
    title: "Pridajte sa",
    cls: "@md:col-start-2 @md:row-start-2",
    links: [
      { href: "/poslat-fotku", label: "Pošlite nám fotku", icon: "camera" },
      { href: FACEBOOK_URL, label: "Facebook", icon: "facebook", external: true, event: "social_facebook_open" },
      ...(INSTAGRAM_URL ? [{ href: INSTAGRAM_URL, label: "Instagram", icon: "instagram" as const, external: true as const, event: "social_instagram_open" }] : []),
    ],
  },
];

const LINK =
  "flex min-w-0 items-center gap-2 py-1 text-[var(--muted)] hover:text-[var(--accent)] hover:underline";

/** Name, slogan and the tester button, link groups with icons, then the safety note and data credits, at the bottom of every page. */
export function SiteFooter({ wide = false, sunk = false }: {
  /** Page content in a centred column (info pages): the landscape still spans the whole window. */
  wide?: boolean;
  /** On the trip page's grey (--page-sunk): the landscape fades in from that colour. */
  sunk?: boolean;
} = {}) {
  const t = useT();
  const lang = useLang();
  const { account } = useAccount();
  // In the iPhone app there is nothing to get, and no call for testers: a released app must not look like a trial version.
  const inApp = useNativeApp() !== null;
  // Signed in: also tell the site, so this account's days of use are counted (the form opens as always).
  const joinTesters = () => {
    if (account) void fetch("/api/tester/join", { method: "POST", keepalive: true, credentials: "same-origin" }).catch(() => undefined);
  };
  return (
    // Sized by its own width, not the screen's: on a computer it also sits in the narrow trip panel.
    <footer className="@container mt-auto border-t border-[var(--border)] pt-5 text-sm text-[var(--muted)]">
      <div className="flex flex-col gap-4 @2xl:grid @2xl:grid-cols-[200px_minmax(0,1fr)] @2xl:gap-x-8">
        <div className="flex flex-col gap-1">
          <picture>
            <source
              srcSet="/brand/turuj-wordmark-on-dark.svg"
              media="(prefers-color-scheme: dark)"
            />
            <img
              src="/brand/turuj-wordmark.svg"
              alt="Túruj"
              width={56}
              height={24}
              className="h-6 w-auto"
            />
          </picture>
          {/* 16 px bold, body font (Peter, 16 Nov, C178): at 13 px the slogan got lost under the logo. "Túruj." with the long ú, like the name (Peter, 16 Nov). */}
          <p className="text-base font-bold text-[var(--foreground)]">
            {t("Neplánuj.")}{" "}
            <span className="accent-on-sunk">{t("Túruj.")}</span>
          </p>
          {/* Who runs it and that it is free (UX audit 2026-11-09). Peter 15 Nov: not on the home hero, here. Reworded 16 Nov (C178). */}
          <p className="text-[13px] text-[var(--muted)]">
            {t("Zadarmo a bez registrácie. Tvoria ho")}{" "}
            <LangLink href="/o-nas" className="font-semibold underline">
              {t("dvaja študenti")}
            </LangLink>
            .
          </p>
          {!inApp && <a
            href={TESTER_FORM_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-umami-event="tester_signup_open"
            onClick={joinTesters}
            className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-2 font-bold whitespace-nowrap text-[var(--accent-contrast)] hover:opacity-90"
          >
            <UiIcon name="star" size={15} />
            {t("Chcem testovať")}
          </a>}
        </div>
        <nav
          aria-label={t("Pätička")}
          className="grid grid-cols-2 gap-x-4 gap-y-4 @md:grid-cols-3"
        >
          {GROUPS.map((g) => (
            <div key={g.title} className={`flex min-w-0 flex-col gap-0.5 ${g.cls ?? ""}`}>
              <h2 className="pb-1 text-[11px] font-extrabold tracking-[0.07em] text-[var(--foreground)] uppercase">
                {t(g.title)}
              </h2>
              {g.links.filter((l) => (!l.skOnly || lang === "sk") && !(inApp && l.href === "/aplikacia")).map((l) =>
                l.external ? (
                  <a
                    key={l.href}
                    href={l.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-umami-event={l.event}
                    className={LINK}
                  >
                    <UiIcon name={l.icon} size={16} />
                    <span className="min-w-0">{t(l.label)}</span>
                  </a>
                ) : (
                  <LangLink key={l.href} href={l.href} className={LINK}>
                    <UiIcon name={l.icon} size={16} />
                    <span className="min-w-0">{t(l.label)}</span>
                  </LangLink>
                ),
              )}
              {g.title === "Kontakt" && (
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="flex min-w-0 items-center gap-2 py-1 accent-on-sunk font-semibold break-all hover:underline"
                >
                  <UiIcon name="mail" size={16} />
                  <span className="min-w-0">{CONTACT_EMAIL}</span>
                </a>
              )}
            </div>
          ))}
        </nav>
        <div className="flex flex-col gap-0.5 border-t border-[var(--border)] pt-3 text-xs @2xl:col-span-2">
          <p>{t("Časy sú odhad. Na horách rozhoduje počasie a vaše sily.")}</p>
          <p>
            {t("Mapa a dáta:")}{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              © OpenStreetMap
            </a>
            ,{" "}
            <a
              href="https://openfreemap.org"
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              OpenFreeMap
            </a>
          </p>
        </div>
      </div>
      <FooterScene wide={wide} sunk={sunk} />
    </footer>
  );
}

/**
 * The season's landscape under everything (C257, Peter 1 Dec 2026: "a fun end to the site"). Daytime,
 * like the header: an evening version was "too much" and didn't blend in (Peter). Reaches the page edges: the column's padding (home and trip
 * page, -mx-4 / -mb-6) or, on centred pages, the whole window.
 */
function FooterScene({ wide, sunk }: { wide: boolean; sunk: boolean }) {
  const t = useT();
  const fade = sunk ? "var(--page-sunk)" : "var(--background)";
  // Back to the top of whatever scrolls: the page, or on a computer the home / trip column.
  const toTop = (e: React.MouseEvent<HTMLButtonElement>) => {
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let el = e.currentTarget.parentElement;
    while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    (el ?? window).scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
  };
  return (
    <div
      className={`relative mt-8 -mb-6 h-[270px] overflow-hidden lg:h-[300px] ${
        wide ? "left-1/2 w-screen -translate-x-1/2" : "-mx-4"
      }`}
    >
      {/* A wide drawing for a whole window, so the slice keeps the mountains instead of a thin middle strip. */}
      {wide ? (
        <SeasonScene season={seasonOf(new Date())} width={1280} height={300} seed={5} sunX={0.78} sunY={0.42} drop={0.1} details={60} className="absolute inset-0 h-full w-full" />
      ) : (
        <SeasonScene season={seasonOf(new Date())} width={440} height={270} seed={5} sunX={0.62} sunY={0.4} drop={0.05} details={30} className="absolute inset-0 h-full w-full" />
      )}
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-20" style={{ background: `linear-gradient(${fade}, transparent)` }} />
      <div className={`relative mx-auto flex items-start justify-between gap-3 px-4 pt-11 ${wide ? "max-w-2xl" : ""}`}>
        <p className="font-display text-[22px] leading-tight font-extrabold text-[#14233b] lg:text-[26px]">{t("Pekný výlet!")}</p>
        <button
          type="button"
          onClick={toTop}
          aria-label={t("Späť hore")}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-white text-[#14233b] shadow-sm transition-transform duration-150 active:scale-95 motion-reduce:transition-none"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V5M6 11l6-6 6 6" />
          </svg>
        </button>
      </div>
    </div>
  );
}
