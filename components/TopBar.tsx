"use client";

import { useModalFocus } from "@/lib/dialogFocus";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { deleteMyAccount, googleHref, onOpenSignIn, signInWithApple, signInWithGoogleInApp, signOut, signedIn, useAccount } from "@/lib/account";
import type { MyAccount } from "@/lib/account";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { PREVIEW_MESSAGE } from "@/lib/previewGuard";
import { langOfPath, langPath, skPath } from "@/lib/lang";
import { rememberLang } from "@/lib/langChoice";
import { canSignIn, useNativeApp } from "@/lib/nativeApp";
import { useSavedTrips } from "@/lib/savedTrips";
import { usePresence } from "@/lib/usePresence";
import { UiIcon } from "@/components/UiIcon";
import { EASE_IN, EASE_OUT, dockMoved, pop } from "@/lib/dockFlip";
import { autoScrolling } from "@/lib/motion";
import type { UiIconName } from "@/lib/uiIcons";

// The account button and the menu (Peter, 2026-10-29). Phone: a bar along the top that slides
// away while scrolling down and comes back on the way up. Computer: a small card in the top
// right corner, over the map.

/** The menu's links, in order. Peter adds more here. */
/** The text links the desktop pill shows before the account button (the menu keeps them too); the last only from xl, so the pill fits on one line at 1024px.
 *  No "Získať appku" on a computer (Peter, 8 Nov): it is for phones; the footer keeps the link. */
const DESKTOP_LINKS = [
  { href: "/ulozene", label: "Moje výlety", cls: "" },
  { href: "/vylety-z", label: "Výlety z miest", cls: "lg:hidden xl:block" },
] as const;

const MENU: { href: string; label: string; icon: UiIconName; cls?: string }[] = [
  { href: "/ulozene", label: "Moje výlety", icon: "list" },
  { href: "/vylety-z", label: "Výlety z miest", icon: "peak" },
  { href: "/aplikacia", label: "Získať appku", icon: "phone", cls: "lg:hidden" },
  { href: "/napiste-nam", label: "Napíšte nám", icon: "chat" },
  { href: "/nahlasit-chybu", label: "Nahlásiť chybu", icon: "flag" },
  { href: "/o-nas", label: "O nás", icon: "person" },
];

/** The phone bar's height, without the notch. */
const BAR_PX = 52;

type Panel = "menu" | "account" | null;

export function TopBar() {
  const t = useT();
  const { trips } = useSavedTrips();
  const path = usePathname() ?? "/";
  // Kept with the page it was opened on: a new page closes it.
  const [opened, setOpened] = useState<{ kind: Panel; path: string }>({ kind: null, path });
  const panel = opened.path === path ? opened.kind : null;
  // The panel stays in the page while it fades out, with the content it had (Peter, 17 Nov).
  const presence = usePresence(panel !== null, 120);
  const [shownKind, setShownKind] = useState<Exclude<Panel, null>>("menu");
  if (panel && panel !== shownKind) setShownKind(panel);
  const setPanel = (p: Panel | ((cur: Panel) => Panel)) => setOpened((o) => ({ kind: typeof p === "function" ? p(o.path === path ? o.kind : null) : p, path }));
  const [shown, setShown] = useState(true);
  const shownRef = useRef(true);
  const [solid, setSolid] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeCode, setNoticeCode] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const { account } = useAccount();

  // Phone: hide on the way down, show on the way up and near the top.
  useEffect(() => {
    let last = window.scrollY;
    // Only scrolling the person did hides or shows the bar. A page that reflows under a click (a switch
    // that changes walk times, a step that opens) moves scrollY too, and that must not read as a scroll
    // direction (Peter, 2026-11-14). Wheel, finger drag, keys and the scrollbar count as input; the window
    // after it covers the momentum glide.
    let lastInput = -Infinity;
    const input = () => void (lastInput = performance.now());
    // A tap is not scrolling: touchend and the mouse only count after a drag / on the scrollbar.
    let dragged = false;
    const onTouchMove = () => {
      dragged = true;
      input();
    };
    const onTouchEnd = () => {
      if (dragged) input();
      dragged = false;
    };
    const onMouse = (e: MouseEvent) => {
      if (e.target === document.documentElement) input();
    };
    const onKey = (e: KeyboardEvent) => {
      if ([" ", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"].includes(e.key)) input();
    };
    const onScroll = () => {
      const y = window.scrollY;
      // The page scrolling itself (a plan step's glide) is not the visitor either, even right after a drag (lib/motion.ts).
      if (y > 8 && (performance.now() - lastInput > 1200 || autoScrolling())) {
        last = y;
        if (shownRef.current) setSolid(true);
        return;
      }
      // Scrolling down from the top, the bar goes straight away: it never turns into the white bar
      // first only to slide off a moment later (Peter, 2026-11-03). It only turns white while shown,
      // and keeps its look while sliding away.
      let next: boolean | null = null;
      if (y <= 8) next = true;
      else if (y > last && (last <= 60 || y - last > 6)) next = false;
      else if (last - y > 6) next = true;
      if (next !== null) setShown(next);
      if (next ?? shownRef.current) setSolid(y > 8);
      if (next !== null) shownRef.current = next;
      last = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", input, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouse);
    window.addEventListener("mouseup", onMouse);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", input);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouse);
      window.removeEventListener("mouseup", onMouse);
    };
  }, []);
  const visible = shown || panel !== null;
  // Coming back into view, the bar's row pops a little as it slides in (not on the first paint).
  const rowRef = useRef<HTMLDivElement>(null);
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current) pop(rowRef.current);
    wasVisible.current = visible;
  }, [visible]);

  // Things stuck to the top of the page (the home page's search row) move down under the bar,
  // in the same frame as the bar itself.
  useLayoutEffect(() => {
    const phone = window.matchMedia("(max-width: 1023.98px)");
    const apply = () => {
      const root = document.documentElement;
      // Everything at the top moves with the bar's easing: a little overshoot coming in, plain going away.
      root.dataset.dock = visible ? "in" : "out";
      root.style.setProperty("--dock-ease", visible ? EASE_IN : EASE_OUT);
      // Hidden, the bar still leaves the strip behind the clock: the iPhone app runs edge to edge, and the start
      // reminder and the search row slid up under the clock and battery (Peter, 22 Dec 2026). Safari's inset is 0.
      const top = visible ? `calc(${BAR_PX}px + env(safe-area-inset-top))` : "env(safe-area-inset-top)";
      document.documentElement.style.setProperty("--topbar", phone.matches ? top : "0px");
      dockMoved();
    };
    apply();
    phone.addEventListener("change", apply);
    return () => phone.removeEventListener("change", apply);
  }, [visible]);

  // Back from Google with a problem: open the account panel and say what happened.
  useEffect(() => {
    const u = new URL(location.href);
    const why = u.searchParams.get("prihlasenie");
    if (!why) return;
    u.searchParams.delete("prihlasenie");
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
    if (why === "zrusene") return;
    const id = setTimeout(() => {
      setNotice(why === "preview" ? PREVIEW_MESSAGE : why === "off" ? "Prihlásenie cez Google ešte nie je zapnuté. Skúste email." : "Prihlásenie cez Google sa nepodarilo. Skúste znova alebo cez email.");
      setNoticeCode(why.startsWith("chyba-") ? why.slice(6).replace(/[^a-z0-9-]/g, "").slice(0, 40) : null);
      setOpened({ kind: "account", path: location.pathname });
    });
    return () => clearTimeout(id);
  }, []);

  // "Prihlásiť sa" in the middle of a page (the saved trips line) asks for the same panel.
  useEffect(() => onOpenSignIn(() => setOpened({ kind: "account", path: location.pathname })), []);

  // A page we come back to (back/forward, a link to a route Next kept in memory) must not show the panel
  // as we left it: state kept with the path would match again. Close on every path change and bfcache restore.
  const lastPath = useRef(path);
  useEffect(() => {
    if (lastPath.current === path) return;
    lastPath.current = path;
    setOpened({ kind: null, path });
  }, [path]);
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && setOpened((o) => ({ ...o, kind: null }));
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  useEffect(() => {
    if (!panel) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpened((o) => ({ ...o, kind: null }));
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpened((o) => ({ ...o, kind: null }));
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [panel]);

  // While the menu or the account panel is open, Tab stays in the bar and the panel; closing gives the focus back to its button (C98).
  useModalFocus(boxRef, panel !== null);

  const toggle = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));
  const initial = account ? (account.name ?? account.email).trim().charAt(0).toUpperCase() : null;

  return (
    <div
      ref={boxRef}
      data-topbar=""
      style={{ transitionTimingFunction: visible ? EASE_IN : EASE_OUT }}
      // Back at the top the bar turns see-through at once, not over 280 ms: iOS reads the colour for the
      // strip behind the clock while the page scrolls, and caught it still white (Peter, 2026-11-05).
      className={`fixed inset-x-0 top-0 z-40 pt-[env(safe-area-inset-top)] ${solid || panel ? "transition-[translate,transform,background-color,box-shadow]" : "transition-[translate,transform]"} duration-[280ms] motion-reduce:transition-none lg:inset-x-auto lg:top-3 lg:right-3 lg:translate-y-0 lg:bg-transparent lg:p-0 lg:shadow-none ${
        visible ? "translate-y-0" : "-translate-y-full"
      } ${
        solid || panel
          ? "bg-[var(--card-bg)] shadow-[0_1px_0_var(--border),0_6px_16px_rgba(20,35,59,.08)]"
          : // See-through over the page's own header: taps go to what is under it (the "Všetky výlety" link,
            // Peter 2026-10-30), only the buttons take them.
            "pointer-events-none bg-transparent"
      }`}
    >
      {/* Overhead above the bar in its own colour: coming in, the bar overshoots a little and this
          fills the top of the screen instead of leaving a gap (Peter, 2026-11-03). */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 bottom-full h-16 lg:hidden ${solid || panel ? "bg-[var(--card-bg)] transition-colors duration-200" : "bg-transparent"}`}
      />
      <div ref={rowRef} className={`flex h-[52px] items-center justify-between gap-2 px-3 lg:h-auto lg:justify-end lg:gap-1 lg:rounded-full lg:bg-[var(--card-bg)] lg:p-1.5 lg:shadow-[var(--shadow-float)]`}>
        {/* The name only once the page's own header (which shows it) has scrolled away. */}
        <LangLink href="/" aria-label="Túruj" className={`block lg:hidden ${solid || panel ? "" : "invisible"}`}>
          <picture>
            <source srcSet="/brand/turuj-wordmark-on-dark.svg" media="(prefers-color-scheme: dark)" />
            <img src="/brand/turuj-wordmark.svg" alt="Túruj" width={56} height={24} className="h-6 w-auto" />
          </picture>
        </LangLink>
        <span className="pointer-events-auto flex items-center gap-2 lg:gap-1 lg:pl-1">
          <nav aria-label={t("Menu")} className="hidden items-center lg:flex">
            {DESKTOP_LINKS.map((l) => {
              const here = skPath(path) === l.href || skPath(path).startsWith(`${l.href}/`);
              return (
                <LangLink
                  key={l.href}
                  href={l.href}
                  aria-current={here ? "page" : undefined}
                  className={`${l.cls} rounded-full px-3 py-2.5 text-[15px] font-semibold text-[var(--foreground)] hover:bg-[var(--segment-bg)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] aria-[current=page]:text-[var(--accent)]`}
                >
                  {t(l.label)}
                  {l.href === "/ulozene" && trips.length > 0 && (
                    <span className="ml-1.5 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold text-[var(--accent-contrast)]">{trips.length}</span>
                  )}
                </LangLink>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => toggle("account")}
            aria-expanded={panel === "account"}
            className="mx-1 hidden h-[42px] items-center gap-2 rounded-full border-[1.5px] border-[var(--accent)] px-4 text-[15px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] lg:flex"
          >
            <UiIcon name="person" size={18} />
            <span className="max-w-[10rem] truncate">{account ? (account.name?.trim().split(/\s+/)[0] ?? t("Môj účet")) : t("Prihlásiť sa")}</span>
          </button>
          <button
            type="button"
            onClick={() => toggle("account")}
            aria-expanded={panel === "account"}
            aria-label={account ? t("Účet") : t("Prihlásiť sa")}
            className={`grid h-10 w-10 place-items-center rounded-full border text-[15px] font-bold lg:hidden ${
              initial ? "border-transparent bg-[var(--accent)] text-[var(--accent-contrast)]" : "border-[var(--border)] bg-[var(--card-bg)] hover:bg-[var(--segment-bg)]"
            }`}
          >
            {initial ?? <UiIcon name="person" size={20} />}
          </button>
          <button
            type="button"
            onClick={() => toggle("menu")}
            aria-expanded={panel === "menu"}
            aria-label={t("Menu")}
            className="grid h-10 w-10 place-items-center rounded-full border border-[var(--border)] bg-[var(--card-bg)] hover:bg-[var(--segment-bg)] lg:h-[42px] lg:w-[42px] lg:border-0"
          >
            {/* The two icons trade places with a quick fade and quarter turn; with reduced motion they just swap. */}
            <span className="grid place-items-center">
              <span className={`col-start-1 row-start-1 transition-[opacity,rotate] duration-150 motion-reduce:transition-none ${panel === "menu" ? "rotate-90 opacity-0 motion-reduce:rotate-0" : ""}`}>
                <UiIcon name="menu" size={20} />
              </span>
              <span className={`col-start-1 row-start-1 transition-[opacity,rotate] duration-150 motion-reduce:transition-none ${panel === "menu" ? "" : "-rotate-90 opacity-0 motion-reduce:rotate-0"}`}>
                <UiIcon name="close" size={20} />
              </span>
            </span>
          </button>
        </span>
      </div>
      {presence.mounted && (
        <div data-state={presence.state} className="pres pres-drop absolute inset-x-3 top-[calc(100%+6px)] max-h-[calc(100dvh-80px)] overflow-y-auto rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--card-bg)] p-2 shadow-[var(--shadow-float)] lg:inset-x-auto lg:right-0 lg:w-80"
          // A tapped link closes the panel before the navigation, so it is never left open behind it.
          onClick={(e) => (e.target as Element).closest("a") && setOpened((o) => ({ ...o, kind: null }))}
        >
          {shownKind === "menu" ? <MenuList /> : <AccountPanel notice={notice} code={noticeCode} onDone={() => setNotice(null)} />}
        </div>
      )}
    </div>
  );
}

function MenuList() {
  const t = useT();
  const lang = useLang();
  // In the iPhone app there is nothing to get.
  const inApp = useNativeApp() !== null;
  const path = usePathname() ?? "/";
  const { trips } = useSavedTrips();
  const other = langOfPath(path) === "en" ? skPath(path) : langPath("en", path);
  const row = "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium hover:bg-[var(--segment-bg)]";
  return (
    <nav aria-label={t("Menu")} className="flex flex-col">
      {MENU.filter((m) => !(inApp && m.href === "/aplikacia")).map((m) => (
        <LangLink key={m.href} href={m.href} className={`${row} ${m.cls ?? ""}`}>
          <span className="text-[var(--muted)]">
            <UiIcon name={m.icon} size={19} />
          </span>
          <span className="flex-1">{t(m.label)}</span>
          {m.href === "/ulozene" && trips.length > 0 && (
            <span className="rounded-full bg-[var(--accent)] px-2 text-xs font-bold text-[var(--accent-contrast)]">{trips.length}</span>
          )}
        </LangLink>
      ))}
      {/* The language as one tap (Peter's pick C, 27 Dec 2026): two links, kept for the next time the app opens (lib/langChoice.ts). */}
      <div className="mt-1 border-t border-[var(--border)] px-1 pt-3">
      <div role="group" aria-label={t("Jazyk")} className="grid grid-cols-2 gap-[3px] rounded-full bg-[var(--segment-bg)] p-[3px]">
        {(["sk", "en"] as const).map((l) => {
          const on = l === lang;
          return (
            <a
              key={l}
              href={on ? path : other}
              hrefLang={l}
              lang={l}
              aria-current={on ? "true" : undefined}
              onClick={(e) => {
                if (on) return e.preventDefault();
                rememberLang(l);
              }}
              className={`grid min-h-10 place-items-center rounded-full text-sm font-semibold ${on ? "bg-[var(--accent)] text-[var(--accent-contrast)]" : "text-[var(--foreground)] hover:bg-[var(--card-bg)]"}`}
            >
              {l === "sk" ? "Slovensky" : "English"}
            </a>
          );
        })}
      </div>
      </div>
      <LangLink href="/nastavenia" className={`${row} mt-1`}>
        <span className="text-[var(--muted)]">
          <UiIcon name="gear" size={19} />
        </span>
        <span className="flex-1">{t("Nastavenia")}</span>
      </LangLink>
    </nav>
  );
}

const ERRORS: Record<string, string> = {
  email: "Skontrolujte email, niečo v ňom chýba.",
  wait: "Kód sme poslali pred chvíľou. Nový o minútu.",
  wrong: "Kód nesedí. Skúste ho prepísať ešte raz.",
  expired: "Tento kód už neplatí. Pošlite si nový.",
  off: "Prihlásenie teraz nefunguje. Skúste to neskôr.",
  preview: PREVIEW_MESSAGE,
  mail: "Email sa nepodarilo poslať. Skúste to neskôr.",
  today: "Dnes sme už poslali priveľa kódov. Prihláste sa heslom alebo cez Google, alebo to skúste zajtra.",
  pw: "Heslo musí mať aspoň 8 znakov.",
  wrongpw: "Email alebo heslo nesedí. Ak ste sa doteraz prihlasovali cez Google alebo kódom, nastavte si heslo cez „Zabudli ste heslo?“.",
  locked: "Priveľa pokusov. Skúste o 15 minút alebo si nastavte nové heslo.",
  apple: "Prihlásenie cez Apple sa nepodarilo. Skúste to znova alebo sa prihláste emailom.",
  google: "Prihlásenie cez Google sa nepodarilo. Skúste to znova alebo sa prihláste emailom.",
  ticket: "Prihlásenie cez Google trvalo pridlho. Skúste to znova.",
};

/** The iPhone app has no Google sign-in, so its messages don't send people there. */
const APP_ERRORS: Record<string, string> = {
  today: "Dnes sme už poslali priveľa kódov. Prihláste sa heslom alebo to skúste zajtra.",
  wrongpw: "Email alebo heslo nesedí. Ak ste sa doteraz prihlasovali inak, nastavte si heslo cez „Zabudli ste heslo?“.",
};

/** login and signup are the two tabs; reset ("Zabudli ste heslo?") and code (sign in by email code) hang off login. */
type Mode = "login" | "signup" | "reset" | "code";

function AccountPanel({ notice, code: why, onDone }: { notice: string | null; code: string | null; onDone: () => void }) {
  const t = useT();
  const lang = useLang();
  const { account } = useAccount();
  const [mode, setMode] = useState<Mode>("login");
  const [verify, setVerify] = useState(false);
  const app = useNativeApp();
  const inApp = app !== null;
  /** App builds that sign in with Apple and Google (lib/nativeApp.ts canSignIn); older ones keep email only. */
  const appSignIn = canSignIn(app);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (account) {
    return (
      <div className="flex flex-col gap-1 p-1">
        <div className="px-2 pt-1 pb-2">
          <p className="font-bold">{account.name ?? t("Prihlásený účet")}</p>
          <p className="truncate text-sm text-[var(--muted)]">{account.email}</p>
        </div>
        <LangLink href="/ulozene" className="flex items-center gap-3 rounded-lg px-2 py-2.5 text-[15px] font-medium hover:bg-[var(--segment-bg)]">
          <span className="text-[var(--muted)]"><UiIcon name="list" size={19} /></span>
          {t("Moje výlety")}
        </LangLink>
        <button type="button" onClick={() => void signOut()} className="flex items-center gap-3 rounded-lg px-2 py-2.5 text-left text-[15px] font-medium hover:bg-[var(--segment-bg)]">
          <span className="text-[var(--muted)]"><UiIcon name="logout" size={19} /></span>
          {t("Odhlásiť sa")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm(inApp ? t("Naozaj zmazať účet? Zmažeme meno, email, heslo aj výlety uložené v účte a nedá sa to vrátiť. Výlety v tomto mobile ostanú.") : t("Naozaj zmazať účet? Zmažeme meno, email, heslo aj výlety uložené v účte a nedá sa to vrátiť. Výlety v tomto prehliadači ostanú."))) return;
            setBusy(true);
            const ok = await deleteMyAccount();
            setBusy(false);
            if (!ok) setError(t("Účet sa teraz nepodarilo zmazať. Skúste neskôr alebo napíšte na info@turuj.sk."));
            // Apple wasn't told (TN3194): say where to finish it by hand.
            else if (ok === "apple-manual") setError(t("Účet je zmazaný. Odstráňte Túruj aj v Nastaveniach iPhonu: vaše meno > Prihlásenie s Apple."));
          }}
          className="mt-1 px-2 py-1.5 text-left text-xs font-medium text-[var(--muted)] underline hover:text-[var(--danger)]"
        >
          {t("Zmazať účet")}
        </button>
        {error && <p className="flex items-start gap-1.5 px-2 text-xs font-semibold text-[var(--danger)]"><UiIcon name="warn" size={14} className="mt-px" /><span>{error}</span></p>}
      </div>
    );
  }

  const go = (m: Mode) => {
    setMode(m);
    setVerify(false);
    setError(null);
    setCode("");
  };

  async function post(url: string, body: object): Promise<{ ok: boolean; json: Record<string, unknown> }> {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, json: await r.json().catch(() => ({})) };
  }

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError(null);
    onDone();
    try {
      await job();
    } catch {
      setError(ERRORS.off);
    }
    setBusy(false);
  }

  /** Apple or Google in the app: each opens Apple's sheet; closing it is no error. */
  const viaApp = (job: () => ReturnType<typeof signInWithApple>) =>
    run(async () => {
      const got = await job();
      if (got && !got.ok && got.error !== "cancelled") fail({ error: got.error });
    });

  const fail = (json: Record<string, unknown>) => setError((inApp ? APP_ERRORS[String(json.error)] : undefined) ?? ERRORS[String(json.error)] ?? ERRORS.off);

  const sendCode = () =>
    run(async () => {
      const { ok, json } = await post("/api/auth/email", { email, lang });
      if (ok) {
        setVerify(true);
        setCode("");
      } else fail(json);
    });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === "login") {
      return void run(async () => {
        const { ok, json } = await post("/api/auth/password", { email, password });
        if (ok && json.account) signedIn(json.account as MyAccount);
        else fail(json);
      });
    }
    // Sign-up and a new password are checked here first, so the email isn't sent for nothing.
    if ((mode === "signup" || (mode === "reset" && verify)) && password.length < 8) return setError(ERRORS.pw);
    if (!verify) return void sendCode();
    void run(async () => {
      const body = mode === "signup" ? { email, code, password, name } : mode === "reset" ? { email, code, password } : { email, code };
      const { ok, json } = await post("/api/auth/code", body);
      if (ok && json.account) signedIn(json.account as MyAccount);
      else fail(json);
    });
  }

  const input = "w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-[16px] outline-none focus:border-[var(--accent)]";
  const main = "w-full rounded-full bg-[var(--accent)] px-4 py-2.5 text-[15px] font-bold text-[var(--accent-contrast)] disabled:opacity-60";
  const link = "text-sm font-semibold text-[var(--accent)]";
  const codeOk = code.replace(/\D/g, "").length === 6;

  const pwField = (id: string, label: string, auto: string) => (
    <div className="relative">
      <label className="sr-only" htmlFor={id}>{t(label)}</label>
      <input
        id={id}
        type={showPw ? "text" : "password"}
        required
        minLength={auto === "new-password" ? 8 : undefined}
        autoComplete={auto}
        placeholder={t(label)}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={`${input} pr-20`}
      />
      <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute top-1/2 right-3 -translate-y-1/2 text-xs font-bold text-[var(--accent)]">
        {showPw ? t("Skryť") : t("Ukázať")}
      </button>
    </div>
  );

  const emailField = (
    <>
      <label className="sr-only" htmlFor="login-email">{t("Email")}</label>
      <input id="login-email" type="email" required autoComplete="email" inputMode="email" placeholder={t("Email")} value={email} onChange={(e) => setEmail(e.target.value)} className={input} readOnly={verify} />
    </>
  );

  const codeField = (
    <>
      <p className="text-sm">{t("Poslali sme 6-miestny kód na {email}. Pozrite aj spam.", { email })}</p>
      <label className="sr-only" htmlFor="login-code">{t("Kód z emailu")}</label>
      <input
        id="login-code"
        autoFocus
        required
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]{6,7}"
        maxLength={7}
        placeholder="123456"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className={`${input} text-center text-[22px] font-bold tracking-[0.3em]`}
      />
    </>
  );

  const label =
    mode === "login"
      ? t("Prihlásiť sa")
      : mode === "signup"
        ? verify ? t("Vytvoriť účet") : t("Pokračovať")
        : mode === "reset"
          ? verify ? t("Uložiť heslo a prihlásiť sa") : t("Poslať kód")
          : verify ? t("Prihlásiť sa") : t("Poslať kód");

  return (
    <div className="flex flex-col gap-3 p-2">
      {mode === "login" || mode === "signup" ? (
        <div role="tablist" className="grid grid-cols-2 rounded-full bg-[var(--segment-bg)] p-1 text-sm font-bold">
          {(["login", "signup"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => go(m)} className={`rounded-full px-3 py-2 ${mode === m ? "bg-[var(--card-bg)] shadow-sm" : "text-[var(--muted)]"}`}>
              {m === "login" ? t("Prihlásiť sa") : t("Vytvoriť účet")}
            </button>
          ))}
        </div>
      ) : (
        <div>
          <button type="button" onClick={() => go("login")} className={link}>← {t("Späť na prihlásenie")}</button>
          <p className="pt-2 text-[17px] font-bold">{mode === "reset" ? t("Nové heslo") : t("Prihlásenie kódom na email")}</p>
          <p className="text-sm text-[var(--muted)]">
            {mode === "reset" ? t("Pošleme vám kód na email a potom si nastavíte nové heslo.") : t("Pošleme vám 6-miestny kód, heslo netreba.")}
          </p>
        </div>
      )}
      {mode === "signup" && !verify && <p className="text-sm text-[var(--muted)]">{t("Účet je zadarmo. Email si overíme jedným kódom.")}</p>}
      {(notice || error) && <p className="flex items-start gap-1.5 rounded-lg bg-[var(--warn-bg)] px-3 py-2 text-sm font-semibold text-[var(--warn)]"><UiIcon name="warn" size={16} className="mt-0.5" /><span>{t((error ?? notice)!)}{!error && why && <span className="font-normal opacity-75"> ({why})</span>}</span></p>}

      <form onSubmit={submit} className="flex flex-col gap-2">
        {mode === "signup" && !verify && (
          <>
            <label className="sr-only" htmlFor="login-name">{t("Meno")}</label>
            <input id="login-name" autoComplete="name" placeholder={t("Meno")} value={name} onChange={(e) => setName(e.target.value)} className={input} maxLength={80} />
          </>
        )}
        {!verify && emailField}
        {mode === "login" && pwField("login-pw", "Heslo", "current-password")}
        {mode === "signup" && !verify && (
          <>
            {pwField("login-pw", "Heslo", "new-password")}
            <p className="px-1 text-xs text-[var(--muted)]">{t("Aspoň 8 znakov.")}</p>
          </>
        )}
        {verify && codeField}
        {mode === "reset" && verify && pwField("login-pw", "Nové heslo", "new-password")}
        <button type="submit" disabled={busy || (verify && !codeOk)} className={main}>
          {busy ? t("Chvíľku…") : label}
        </button>
        {verify ? (
          <div className="flex justify-between gap-2">
            <button type="button" className={link} onClick={() => (setVerify(false), setError(null))}>{t("Iný email")}</button>
            <button type="button" className={link} disabled={busy} onClick={() => void sendCode()}>{t("Poslať znova")}</button>
          </div>
        ) : (
          mode === "login" && (
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
              <button type="button" className={link} onClick={() => go("reset")}>{t("Zabudli ste heslo?")}</button>
              <button type="button" className={link} onClick={() => go("code")}>{t("Prihlásiť sa kódom")}</button>
            </div>
          )
        )}
      </form>

      {(mode === "login" || mode === "signup") && !verify && (
        <>
          {/* In the iPhone app Google refuses to sign people in inside the app's own window, and the App Store asks for
              Sign in with Apple wherever Google is offered. So the app shows both, each in Apple's sign-in sheet, and
              only in builds that can (canSignIn); older builds offer email only. */}
          {appSignIn && (
            <>
              <div className="flex items-center gap-3 text-xs font-semibold text-[var(--muted)]">
                <span className="h-px flex-1 bg-[var(--border)]" />
                {t("alebo")}
                <span className="h-px flex-1 bg-[var(--border)]" />
              </div>
              {/* Apple first and at least as big as Google (App Review 4.8, Apple's button guidelines: black, logo + "Continue with Apple"). */}
              <button type="button" disabled={busy} onClick={() => void viaApp(signInWithApple)} className="flex items-center justify-center gap-2 rounded-full bg-black px-4 py-2.5 text-[15px] font-bold text-white disabled:opacity-60 dark:bg-white dark:text-black">
                <AppleLogo />
                {t("Pokračovať s Apple")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void viaApp(() => signInWithGoogleInApp(lang))}
                className="flex items-center justify-center gap-2.5 rounded-full border border-[var(--border)] bg-white px-4 py-2.5 text-[15px] font-bold text-[#1f1f1f] hover:border-[var(--accent)] disabled:opacity-60"
              >
                <GoogleG />
                {t("Pokračovať cez Google")}
              </button>
            </>
          )}
          {!inApp && (
            <>
              <div className="flex items-center gap-3 text-xs font-semibold text-[var(--muted)]">
                <span className="h-px flex-1 bg-[var(--border)]" />
                {t("alebo")}
                <span className="h-px flex-1 bg-[var(--border)]" />
              </div>
              <a
                href="/api/auth/google"
                onClick={(e) => (e.currentTarget.href = googleHref())}
                className="flex items-center justify-center gap-2.5 rounded-full border border-[var(--border)] bg-white px-4 py-2.5 text-[15px] font-bold text-[#1f1f1f] hover:border-[var(--accent)]"
              >
                <GoogleG />
                {t("Pokračovať cez Google")}
              </a>
            </>
          )}
          <p className="px-1 text-center text-xs text-[var(--muted)]">
            {t("Prihlásením súhlasíte s")} <LangLink href="/podmienky" className="underline">{t("podmienkami")}</LangLink>.{" "}
            {t("Ako chránime údaje:")} <LangLink href="/sukromie" className="underline">{t("Súkromie")}</LangLink>.
          </p>
        </>
      )}
    </div>
  );
}

function AppleLogo() {
  return (
    <svg width="16" height="18" viewBox="0 0 814 1000" aria-hidden="true" fill="currentColor">
      <path d="M788 341c-6 4-108 62-108 190 0 149 131 201 135 202-1 3-21 72-69 142-43 62-88 124-156 124s-86-40-165-40c-77 0-104 41-166 41s-106-57-156-127C45 791 0 666 0 548 0 358 124 257 246 257c65 0 119 43 160 43 39 0 100-45 174-45 28 0 129 3 196 86zM559 163c31-37 53-88 53-139 0-7-1-14-2-20-50 2-110 34-146 76-28 32-55 83-55 135 0 8 1 16 2 18 3 1 9 2 14 2 45 0 102-30 134-72z" />
    </svg>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
