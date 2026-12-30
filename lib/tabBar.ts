"use client";

import { useEffect, useSyncExternalStore } from "react";

// Pages and windows that need the phone's bottom edge for themselves (a map on the full screen, a trip preview sheet)
// hide the bottom bar (components/TabBar.tsx) while they are open. Each caller holds one hide; the bar shows when none is held.
let hides = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** Hides the bottom bar while `hide` is true. */
export function useHideTabBar(hide: boolean) {
  useEffect(() => {
    if (!hide) return;
    hides += 1;
    emit();
    return () => {
      hides -= 1;
      emit();
    };
  }, [hide]);
}

/** True while something on the page has asked the bar to step aside. */
export function useTabBarHidden(): boolean {
  return useSyncExternalStore(subscribe, () => hides > 0, () => false);
}

/**
 * Paths with their own buttons along the bottom, where the bar never shows (Peter 30 Dec 2026: "hide it when planning
 * the trip so that it is not in the way"): a trip's intro and step pages and its custom route builder, all under /trasa/.
 */
export function barlessPath(skPath: string): boolean {
  return skPath.startsWith("/trasa/");
}
