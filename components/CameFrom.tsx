"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useSyncExternalStore, type MouseEvent } from "react";
import { arrive, cameFrom, oneStepBackIsSafe, readTrail, tripSlug, tripsOn, type Visit } from "@/lib/cameFrom";
import { useLang, useT } from "@/lib/i18n";
import { langPath } from "@/lib/lang";

// The back link that names the page the visitor came from and takes them back to it (Peter,
// 25 Nov 2026, C219). <Here> on a page writes it into this tab's trail (lib/cameFrom.ts, kept in
// sessionStorage); useCameFrom() reads the page under the current one; backClick() goes back to it
// through the browser's own history, so the page comes back as it was left: the plan, the open step,
// the place in the list.

const KEY = "turuj-trail";
const CHANGED = "turuj-trail-changed";

/** The address a step in the browser's history (back, forward, our link) has just landed on. */
let stepped: string | null = null;
/** The page (pathname) that is about to take the current one's place: another route of the same trip (swapRoute). */
let swapTo: string | null = null;
/** True until the first page of this page load has been counted. */
let fresh = true;

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    stepped = window.location.pathname;
  });
}

function stored(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    // Storage blocked: no trail, every back link keeps its plain form.
    return null;
  }
}

function visit(path: string, label: string): void {
  let back = stepped === path;
  stepped = null;
  const swap = swapTo === path;
  swapTo = null;
  if (fresh) {
    fresh = false;
    // Going back to a page that had to load anew (after a reload there is no popstate to hear).
    const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type === "back_forward") back = true;
  }
  const trail = arrive(readTrail(stored()), { path, href: path + window.location.search, label, len: window.history.length }, back && !swap, swap);
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * Call just before opening another route of the trip being planned, as a replace (not a push) in the browser's
 * history: the route list, a route line on the map, "Dá sa aj kratšie". Each pick used to be a page of its own, so
 * after trying a few routes it took that many backs to reach the trip list (Peter, 1 Dec 2026). `path` is the new
 * page's pathname, language prefix included.
 */
export function swapRoute(path: string): void {
  swapTo = path;
}

/** The trips the visitor can still step back to in this tab (their slugs). */
export function tripsBehind(): string[] {
  return tripsOn(readTrail(stored()));
}

/**
 * Put on a page to give it a name in the trail. `label` is what a back link TO this page says;
 * `translate` runs it through the page's language first (for pages that have no `lang` at hand).
 */
export function Here({ label, translate = false }: { label: string; translate?: boolean }) {
  const pathname = usePathname();
  const t = useT();
  const text = translate ? t(label) : label;
  useEffect(() => {
    visit(pathname, text);
  }, [pathname, text]);
  return null;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

/** The page the visitor came to this one from; null on the server, on the first page and without storage. */
export function useCameFrom(): Visit | null {
  const pathname = usePathname();
  const raw = useSyncExternalStore(subscribe, stored, () => null);
  return useMemo(() => cameFrom(readTrail(raw), pathname), [raw, pathname]);
}

interface HistoryEntryLike {
  url: string | null;
  key: string;
  index: number;
}
interface NavigationLike {
  currentEntry: HistoryEntryLike | null;
  entries(): HistoryEntryLike[];
  traverseTo(key: string): unknown;
}

/** Opens `from` as a new page, counted as going back so the two pages don't name each other in turns. */
function openPlain(from: Visit): void {
  stepped = from.path;
  window.location.assign(from.href);
}

/** After a step back: if it did not land on `from`, open that page plainly, so the link never does nothing. */
function landOrOpen(from: Visit): void {
  let done = false;
  const stop = () => {
    done = true;
    window.removeEventListener("popstate", check);
    window.removeEventListener("pagehide", stop);
    window.clearTimeout(timer);
  };
  const check = () => {
    if (done) return;
    stop();
    if (window.location.pathname !== from.path) openPlain(from);
  };
  // A step inside the site changes the address at once and says so; a step that reloads the page takes this one away
  // (pagehide: if the page is kept and comes back with forward, the timer must not fire then and open `from`).
  window.addEventListener("popstate", check);
  window.addEventListener("pagehide", stop);
  const timer = window.setTimeout(check, 1200);
}

/**
 * Click on a back link to `from`: step back in the browser's history to that page instead of opening
 * it as a new one. Where the browser can list its history (Navigation API) the step goes to exactly
 * that page; elsewhere it is one step back, and only while this page has added no history entries of
 * its own (lib/cameFrom.ts oneStepBackIsSafe). With no history to step through (a tab opened on this
 * page) the link works as a plain link. A step that fails or lands elsewhere opens the page plainly.
 */
export function backClick(e: MouseEvent, from: Visit): void {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const nav = (window as unknown as { navigation?: NavigationLike }).navigation;
  if (nav?.currentEntry && typeof nav.entries === "function" && typeof nav.traverseTo === "function") {
    const entries = nav.entries();
    for (let i = nav.currentEntry.index - 1; i >= 0; i--) {
      const url = entries[i]?.url;
      if (url && new URL(url).pathname === from.path) {
        e.preventDefault();
        try {
          const step = nav.traverseTo(entries[i].key) as { committed?: Promise<unknown> } | undefined;
          step?.committed?.catch(() => openPlain(from));
          // A step that neither lands nor fails left the link doing nothing, while the top bar's buttons still worked
          // (Peter, iPhone app, 23 Dec 2026): the same safety net as the one-step back below.
          landOrOpen(from);
        } catch {
          openPlain(from);
        }
        return;
      }
    }
  } else if (window.history.length > 1 && oneStepBackIsSafe(readTrail(stored()), window.history.length)) {
    e.preventDefault();
    window.history.back();
    landOrOpen(from);
    return;
  }
  // Opens as a new page: count it as going back all the same, so the two pages don't name each other in turns.
  stepped = from.path;
}

/**
 * The text link at the top of a plain page: "← Popradské pleso" back to the page the visitor came
 * from, "← Všetky výlety" home when the page was opened directly. `noTrips`: never back to a trip page,
 * home instead. Moje výlety lists the trips already, and a back link to the trip just left turned the
 * trip's "← Moje výlety" and this one into a loop (Peter, 28 Nov 2026).
 */
export function PageBackLink({ noTrips = false }: { noTrips?: boolean }) {
  const t = useT();
  const lang = useLang();
  const came = useCameFrom();
  const from = noTrips && came && tripSlug(came.path) ? null : came;
  return (
    <Link
      href={from ? from.href : langPath(lang, "/")}
      onClick={from ? (e) => backClick(e, from) : undefined}
      // Below lg the top bar's two round buttons lie over the right end of this row: a long name stops short of them.
      // In the iPhone app the page runs under the clock: the link moves down below it, level with the top bar's
      // buttons (0 in a browser, where the page starts below the clock anyway; Peter 22 Dec 2026).
      className="mt-[env(safe-area-inset-top)] block w-fit max-w-[calc(100%-6rem)] truncate text-sm font-semibold text-[var(--accent)] lg:mt-0 lg:max-w-full"
    >
      ← {from ? from.label : t("Všetky výlety")}
    </Link>
  );
}
