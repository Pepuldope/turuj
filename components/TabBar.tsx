"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { openSignIn } from "@/lib/account";
import { track } from "@/lib/analytics";
import { LangLink, useT } from "@/lib/i18n";
import { skPath } from "@/lib/lang";
import { useSavedTrips } from "@/lib/savedTrips";
import { barlessPath, useTabBarHidden } from "@/lib/tabBar";
import { UiIcon } from "@/components/UiIcon";
import type { UiIconName } from "@/lib/uiIcons";

/** The bar's height above the phone's own bottom edge (the home indicator's safe area comes on top). */
export const TAB_BAR_PX = 60;

/**
 * Phone and iPhone app: Objaviť · Moje výlety · Účet along the bottom (Peter 30 Dec 2026, C318: Moje výlety was not a
 * main focus of the site). Never on a computer (lg and up), on a trip's pages while planning, on the trail screen (it holds a
 * hide) or while typing. Pages with their own fixed things near the bottom read --tabbar-h to sit above it.
 */
export function TabBar() {
  const t = useT();
  const path = skPath(usePathname() ?? "/");
  const hiddenByPage = useTabBarHidden();
  const typing = useTyping();
  const { trips } = useSavedTrips();
  const planned = trips.filter((trip) => !trip.doneAt).length;
  const show = !barlessPath(path) && !hiddenByPage && !typing;

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--tabbar-h", show ? `calc(${TAB_BAR_PX}px + env(safe-area-inset-bottom))` : "0px");
    return () => root.style.setProperty("--tabbar-h", "0px");
  }, [show]);

  if (barlessPath(path)) return null;
  const tab = "relative flex flex-1 flex-col items-center justify-center gap-0.5 pt-1.5 text-[12px] font-semibold text-[var(--muted)] aria-[current=page]:font-extrabold aria-[current=page]:text-[var(--accent)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)]";
  const icon = (name: UiIconName, badge?: number) => (
    <span className="relative grid h-6 place-items-center">
      <UiIcon name={name} size={24} />
      {!!badge && (
        <span className="absolute -top-1.5 left-[calc(50%+5px)] grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--accent)] px-1 text-[11px] leading-none font-extrabold text-[var(--accent-contrast)]">
          {badge}
        </span>
      )}
    </span>
  );
  return (
    <>
      {/* Room at the end of the page, so the footer's last line is not under the bar. */}
      <div aria-hidden className="shrink-0 lg:hidden" style={{ height: show ? `calc(${TAB_BAR_PX}px + env(safe-area-inset-bottom))` : 0 }} />
      <nav
        aria-label={t("Hlavné menu")}
        data-state={show ? "open" : "closed"}
        className={`fixed inset-x-0 bottom-0 z-30 flex border-t border-[var(--border)] bg-[var(--card-bg)] pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(20,35,59,.06)] transition-transform duration-200 motion-reduce:transition-none lg:hidden ${show ? "" : "pointer-events-none translate-y-full"}`}
        style={{ height: `calc(${TAB_BAR_PX}px + env(safe-area-inset-bottom))` }}
      >
        <LangLink href="/" aria-current={path === "/" ? "page" : undefined} className={tab}>
          {icon("compass")}
          {t("Objaviť")}
        </LangLink>
        <LangLink href="/ulozene" onClick={() => track("my_trips_open", { from: "tabbar" })} aria-current={path === "/ulozene" ? "page" : undefined} className={tab}>
          {icon("bookmark", planned)}
          {t("Moje výlety")}
        </LangLink>
        <button type="button" onClick={() => openSignIn()} className={tab}>
          {icon("person")}
          {t("Účet")}
        </button>
      </nav>
    </>
  );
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
