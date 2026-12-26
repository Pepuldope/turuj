"use client";

import { useMemo, useSyncExternalStore } from "react";
import { CUSTOM_ROUTE_COLOURS } from "@/lib/palette";
import type { Closure } from "@/lib/types";

/**
 * Custom routes saved on this device (preview: localStorage only; syncing comes with accounts). Only the route's own
 * points and place names, nothing about the visitor. Read by the route page and by the trip's route list (option A,
 * Peter 23 Dec 2026: saved routes are rows of the list, "+ Vlastná trasa" the last row).
 */
export const SAVED_KEY = "turuj-custom-routes";

export interface SavedRoute {
  /** The trip page the route was made on. */
  place: string;
  /** That trip's name, for "Moje výlety" (older saves don't have it). */
  placeName?: string;
  mode: "car" | "bus";
  /** [lon, lat] */
  start: [number, number];
  points: [number, number][];
  closed: boolean;
  /** Not a loop: there and back on the same paths (the default since Peter, 26 Dec 2026). Older one-way saves lack it. */
  back?: boolean;
  min: number;
  /** One way by car: minutes from the last point back to the car park (counted in the day). */
  backMin?: number;
  m: number;
  up?: number;
  /** Names of the picked places, in walking order. */
  names?: string[];
  /** The start's name (car park or stop) and, for a car park, whether it's paid (null: the map data doesn't say). */
  startName?: string;
  fee?: boolean | null;
  /** The day's goal on the line (index) and its name: the trip's own goal when the walk passes it, else the best-known
   * picked place. Older saves don't have it. */
  goalAt?: number;
  /** The same goal as a share of the way, 0..1. */
  goalShare?: number;
  goalName?: string;
  /** Height along the walk: [share of the way 0..1, metres], about 80 points (older saves don't have it). */
  ele?: [number, number][];
  /** The walk's line, [lon, lat] every ~25 m, so the trip page can draw it without the path map. */
  line?: [number, number][];
  /** Closure rules the walk uses, whatever their dates, so a plan for a later day still warns (older saves don't have it). */
  closures?: Closure[];
}

const isRoute = (e: unknown): e is SavedRoute => {
  const r = e as SavedRoute;
  return !!r && typeof r.place === "string" && Array.isArray(r.start) && Array.isArray(r.points) && typeof r.min === "number" && typeof r.m === "number";
};

/** Every saved route, oldest first, keeping their places in the list (a row links to its index). */
export function readSaved(): SavedRoute[] {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.map((e) => (isRoute(e) ? e : null)).filter((e): e is SavedRoute => e !== null) : [];
  } catch {
    return [];
  }
}

const subscribe = (on: () => void) => {
  window.addEventListener("storage", on);
  return () => window.removeEventListener("storage", on);
};
/** The saved list as stored (a string, so React can compare it); empty on the server and the first client draw. */
export function useSavedText(): string {
  return useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(SAVED_KEY) ?? "";
      } catch {
        return "";
      }
    },
    () => "",
  );
}

// The custom route picked for a trip's plan (Peter 23 Dec 2026: a saved route carries on into Kedy, Cesta and Váš
// deň like a main route). Per trip page, for this browser session, like the picked car park (components/TripAccess.tsx).
const ACTIVE_KEY = "turuj-custom-active";
const ACTIVE_EVENT = "turuj-custom-active";

function readActive(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(ACTIVE_KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

/** Pick saved route `index` for the plan of trip page `place` (null: back to the trip's own routes). */
export function setActiveCustom(place: string, index: number | null) {
  try {
    const all = readActive();
    if (index === null) delete all[place];
    else all[place] = index;
    sessionStorage.setItem(ACTIVE_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: nothing is picked.
  }
  window.dispatchEvent(new Event(ACTIVE_EVENT));
}

/** Forget every pick: saved routes are picked by their place in the list, and saving rewrites the list (an older copy
 * of the same route goes, the list keeps 30), so an old pick could point at another route (review 23 Dec 2026). */
export function clearAllActiveCustom() {
  clearActiveCustom(Object.keys(readActive()));
}

/** Back to the trip's own routes on all these trip pages. */
export function clearActiveCustom(places: string[]) {
  const all = readActive();
  if (!places.some((p) => p in all)) return;
  for (const p of places) delete all[p];
  try {
    sessionStorage.setItem(ACTIVE_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: nothing was picked either.
  }
  window.dispatchEvent(new Event(ACTIVE_EVENT));
}

const subscribeActive = (on: () => void) => {
  window.addEventListener(ACTIVE_EVENT, on);
  window.addEventListener("storage", on);
  return () => {
    window.removeEventListener(ACTIVE_EVENT, on);
    window.removeEventListener("storage", on);
  };
};

/** The saved route picked for this trip page's plan, with its index, or null. */
export function useActiveCustom(place: string): { route: SavedRoute; index: number } | null {
  const index = useSyncExternalStore(subscribeActive, () => readActive()[place] ?? -1, () => -1);
  const text = useSavedText();
  return useMemo(() => {
    if (index < 0 || !text) return null;
    const route = readSaved()[index];
    return route && route.place === place && route.line?.length ? { route, index } : null;
  }, [index, text, place]);
}

/** A saved route's colour: by its place among its trip's saved routes, newest first (lib/palette.ts). */
export function customColourAt(index: number): string {
  const list = readSaved();
  const place = list[index]?.place;
  const rank = list
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.place === place)
    .reverse()
    .findIndex(({ i }) => i === index);
  return CUSTOM_ROUTE_COLOURS[Math.max(0, rank) % CUSTOM_ROUTE_COLOURS.length];
}

/** Deletes saved route `index` (as readSaved counts) and forgets any pick on that trip, whose indexes just moved. */
export function removeSaved(index: number) {
  const list = readSaved();
  const gone = list[index];
  if (!gone) return;
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list.filter((_, i) => i !== index)));
  } catch {
    return;
  }
  clearActiveCustom([...new Set(list.map((e) => e.place))]);
  window.dispatchEvent(new StorageEvent("storage"));
}

/** Picks `route` on its trip: the same route already in the list, or a copy of it put back at the end. */
export function pickCustom(route: SavedRoute) {
  const same = (e: SavedRoute) => JSON.stringify([e.place, e.start, e.points, e.closed]) === JSON.stringify([route.place, route.start, route.points, route.closed]);
  const list = readSaved();
  let index = list.findIndex(same);
  if (index < 0) {
    const next = [...list, route].slice(-30);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    } catch {
      return;
    }
    index = next.length - 1;
    window.dispatchEvent(new StorageEvent("storage"));
  }
  setActiveCustom(route.place, index);
}
