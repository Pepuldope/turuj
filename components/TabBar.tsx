"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { track } from "@/lib/analytics";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { langPath, skPath } from "@/lib/lang";
import { barlessPath, useTabBarHidden } from "@/lib/tabBar";
import { UiIcon } from "@/components/UiIcon";
import type { UiIconName } from "@/lib/uiIcons";

const TABS = ["/", "/vylety-z", "/ulozene", "/nastavenia"] as const;

/** The bar's height above the phone's own bottom edge (the home indicator's safe area comes on top). */
export const TAB_BAR_PX = 60;

/**
 * Phone and iPhone app: Objaviť · Z mesta · Moje výlety · Nastavenia along the bottom (Peter 30 Dec 2026, C318: Moje výlety was not a
 * main focus of the site). Never on a computer (lg and up), on a trip's pages while planning, on the trail screen (it holds a
 * hide) or while typing. Pages with their own fixed things near the bottom read --tabbar-h to sit above it.
 */
export function TabBar() {
  const t = useT();
  const path = skPath(usePathname() ?? "/");
  const hiddenByPage = useTabBarHidden();
  const typing = useTyping();
  const show = !barlessPath(path) && !hiddenByPage && !typing;
  const firm = useFirmTaps();
  const lang = useLang();
  const router = useRouter();
  // The tab you tapped lights up at once, before its page is in (Peter 31 Dec 2026: switching felt slow).
  const [pressed, setPressed] = useState<{ href: string; from: string } | null>(null);
  const at = pressed && pressed.from === path ? pressed.href : path;
  const here = (href: string) => (href === "/" ? at === "/" : at === href || at.startsWith(`${href}/`)) ? ("page" as const) : undefined;
  const press = (href: string) => () => setPressed({ href, from: path });

  // The tabs' pages load ahead once the page has settled, so a tap switches with no wait (Peter 31 Dec 2026:
  // 300-1200 ms). Only the four tab pages, only while the bar shows, when the phone is idle, never with data saving on
  // or on 2G. Each is a small static page (a few kB); the router keeps them a while, so moving between tabs refetches little.
  useEffect(() => {
    if (!show || saveData()) return;
    // After the page has drawn and the phone is idle, so the page you are on never waits for these.
    let idle = 0;
    const id = window.setTimeout(() => {
      const go = () => {
        for (const href of TABS) if (href !== path) router.prefetch(langPath(lang, href));
      };
      idle = "requestIdleCallback" in window ? window.requestIdleCallback(go, { timeout: 3000 }) : (go(), 0);
    }, 1500);
    return () => {
      window.clearTimeout(id);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, [show, path, lang, router]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--tabbar-h", show ? `calc(${TAB_BAR_PX}px + env(safe-area-inset-bottom))` : "0px");
    return () => root.style.setProperty("--tabbar-h", "0px");
  }, [show]);

  if (barlessPath(path)) return null;
  const tab = "relative flex flex-1 flex-col items-center justify-center gap-0.5 pt-1.5 whitespace-nowrap text-[11.5px] font-semibold text-[var(--muted)] aria-[current=page]:font-extrabold aria-[current=page]:text-[var(--accent)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)]";
  // No count on the tab: a number there reads as unread notifications (Peter 31 Dec 2026); home shows the plans.
  const icon = (name: UiIconName) => (
    <span className="relative grid h-6 place-items-center">
      <UiIcon name={name} size={24} />
    </span>
  );
  return (
    <>
      {/* Room at the end of the page, so the footer's last line is not under the bar. */}
      <div aria-hidden className="shrink-0 lg:hidden" style={{ height: show ? `calc(${TAB_BAR_PX}px + env(safe-area-inset-bottom))` : 0 }} />
      <nav
        aria-label={t("Hlavné menu")}
        data-state={show ? "open" : "closed"}
        {...firm}
        className={`fixed inset-x-0 bottom-0 z-30 flex touch-none select-none [-webkit-touch-callout:none] border-t border-[var(--border)] bg-[var(--card-bg)] pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(20,35,59,.06)] transition-transform duration-200 motion-reduce:transition-none lg:hidden ${show ? "" : "pointer-events-none translate-y-full"}`}
        style={{ height: `calc(${TAB_BAR_PX}px + env(safe-area-inset-bottom))` }}
      >
        {/* Four tabs (Peter 31 Dec 2026): the two ways to find a trip on the left, your own things on the right, Nastavenia
            last. Účet went: it only opened the sign-in window the round button top right opens. */}
        <LangLink href="/" onClick={press("/")} aria-current={here("/")} className={tab}>
          {icon("compass")}
          {t("Objaviť")}
        </LangLink>
        <LangLink href="/vylety-z" onClick={press("/vylety-z")} aria-current={here("/vylety-z")} className={tab}>
          {icon("pin")}
          {t("Z mesta")}
        </LangLink>
        <LangLink href="/ulozene" onClick={() => (press("/ulozene")(), track("my_trips_open", { from: "tabbar" }))} aria-current={here("/ulozene")} className={tab}>
          {icon("bookmark")}
          {t("Moje výlety")}
        </LangLink>
        <LangLink href="/nastavenia" onClick={press("/nastavenia")} aria-current={here("/nastavenia")} className={tab}>
          {icon("gear")}
          {t("Nastavenia")}
        </LangLink>
      </nav>
    </>
  );
}

/** The phone asked to save data, or the connection is slow (2G): load nothing ahead. */
function saveData(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!c && (c.saveData === true || /(^|-)2g$/.test(c.effectiveType ?? ""));
}

/** A text field has focus: the phone's keyboard is up, and the bar would ride on top of it. */
function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (el: Element | null) =>
      el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["button", "checkbox", "radio", "range", "submit"].includes(el.type));
    const onFocus = () => setTyping(isField(document.activeElement));
    const onBlur = () => requestAnimationFrame(onFocus);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
    };
  }, []);
  return typing;
}

/**
 * Taps on the bar always count (Peter 31 Dec 2026: a tap was sometimes lost, read as a tiny scroll, or seemed to reach the
 * page behind). The bar never scrolls (touch-none), and when a finger goes down and up on the same tab without moving
 * far but the phone sends no click (it stopped a scroll with that touch, or the finger moved a few pixels), the tab is
 * clicked once from here. A click the phone does send is left alone, so nothing runs twice.
 */
function useFirmTaps() {
  const down = useRef<{ el: Element; x: number; y: number } | null>(null);
  const clicked = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const tabOf = (target: EventTarget | null) => (target instanceof Element ? target.closest("a,button") : null);
  return {
    onPointerDown(e: PointerEvent) {
      if (e.pointerType === "mouse") return;
      const el = tabOf(e.target);
      down.current = el ? { el, x: e.clientX, y: e.clientY } : null;
      clicked.current = false;
    },
    onPointerUp(e: PointerEvent) {
      const start = down.current;
      down.current = null;
      if (!start || e.pointerType === "mouse") return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 32) return;
      const el = start.el;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        if (!clicked.current && el.isConnected && el instanceof HTMLElement) el.click();
      }, 120);
    },
    onPointerCancel() {
      down.current = null;
    },
    onClickCapture() {
      clicked.current = true;
    },
  };
}
