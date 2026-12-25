"use client";

import type { SavedRoute } from "@/lib/customSaved";
import type { TripStop } from "@/lib/tripStops";
import { useCallback, useSyncExternalStore } from "react";
import type { Closure, LatLng } from "@/lib/types";
import type { TripProfile } from "@/lib/tripProfile";
import type { FixedRide } from "@/lib/dayPlan";
import type { Travel } from "@/lib/tripSettings";
import type { WalkTrip } from "@/lib/onTrail";
import type { TrailStop } from "@/lib/wayAhead";
import type { BBox } from "@/lib/types";
import type { WeatherForecast } from "@/lib/weather";
import "@/lib/legacyStorage";

/**
 * A saved trip: one trail + the day it's planned for, kept on this device only
 * (no accounts). Snapshots everything the saved-trips page needs, so it renders
 * offline without the trail database.
 */
export interface SavedTrip {
  slug: string;
  /** This plan's own key when the route has more than one plan (C235): `<slug>--<base36 time>`. Missing on the first plan of a route, then the slug is its key. */
  key?: string;
  /** The main trip's slug of the place this route belongs to; missing on trips saved before visits existed. */
  place?: string;
  /** The route as step 1 names it: the trip's slug, or `<slug>/okruh` when the plan was made on the loop page; missing on older saves, then the slug counts. */
  route?: string;
  name: string;
  date: string;
  time: string;
  start: { lat: number; lon: number; label: string } | null;
  /** One-way ride at save time (drive, or bus/train); null without a start. */
  driveMin: number | null;
  /** Walking time as planned, kids pace and the walk from the parking or stop included. */
  hikeMin: number;
  /** The group's travel choice when saved, put back on Otvoriť; missing on trips saved before it existed. */
  travel?: Travel;
  /** The plan went by bus or train (the choice, or a start with no parking). */
  transit?: boolean;
  withKids?: boolean;
  /** Real train times the plan used, so the saved day shows the same times as the trip page. */
  fixed?: FixedRide | null;
  sun: LatLng;
  /** Height profile for the sun-arc picture; missing on trips saved before it existed. */
  profile?: TripProfile | null;
  /** The car park or stop picked, "Pešo" and the own stay at the goal; put back on Otvoriť. Missing on trips saved before it existed. */
  access?: SavedAccess;
  /** The stops the group added (only a saved trip keeps them); put back on Otvoriť. */
  stops?: TripStop[];
  savedAt: string;
  /** When the group said they went (Bol som tu); missing while still planned. */
  doneAt?: string;
  /** "Ešte nie" on the trip page: don't ask "Boli ste na výlete?" again for this day. */
  skipAsk?: boolean;
  /** A quick review was sent for this trip from this browser. */
  reviewed?: boolean;
  /** The walk itself, for the trail screen ("Začať výlet"); missing on trips saved before it existed. */
  trail?: SavedTrail;
  /** A day planned on a custom route (Vlastná trasa): that route, so the card names it and Otvoriť picks it again. */
  custom?: SavedRoute;
  /** The trail's GPX file address, so another device can make its offline copy; missing on trips saved before account sync. */
  gpx?: string | null;
  /** The trail's closure rules at save time, so the list can warn about a closed day offline; missing on trips saved before it existed. */
  closures?: Closure[];
  /** The evening-before reminder (push): true on, false switched off by the group, missing until first offered. */
  eve?: boolean;
  /** The forecast for the trip day, kept so the saved trip shows it offline; refreshed whenever the list loads a newer one. Missing on trips saved before it existed. */
  weather?: SavedWeather;
  /** Offline copy state: the page, GPX and map tiles. "none": the plan came from the account and this device has not made its offline copy yet. */
  offline: "ok" | "failed" | "pending" | "none";
  /** When the plan itself last changed on any device (ms); decides which copy wins in account sync. Missing on trips saved before sync existed (then savedAt counts). */
  changedAt?: number;
}

/**
 * The choices on the access and goal steps that change the day (outside review, Dec 2026: without them a reopened plan
 * fell back to the default car park, then offered "Uložiť zmeny", which overwrote the good plan).
 */
export interface SavedAccess {
  /** Index into the trip's car parks (0 = our default). */
  parking: number;
  /** The stop picked, as an index in nearest-walk order; null = the default. */
  stop: number | null;
  /** "Pešo" from the start. */
  walking: boolean;
  /** Own minutes at the goal; null = the default for the place. */
  stay: number | null;
}

/**
 * The same choices? A plan saved before access existed doesn't know them: only its walking time tells (as before), so
 * an older plan does not turn into "Uložiť zmeny" by itself.
 */
export function sameAccess(a: SavedAccess | undefined, b: SavedAccess): boolean {
  if (!a) return true;
  return a.parking === b.parking && a.stop === b.stop && a.walking === b.walking && a.stay === b.stay;
}

/** A plan's key: its own key, or the slug for a route's first plan (all plans saved before C235). */
export const planKey = (trip: Pick<SavedTrip, "slug" | "key">): string => trip.key ?? trip.slug;

/** A key for one more plan of the same route; never the bare slug, so the first plan keeps its key. */
export function newPlanKey(slug: string, taken: Iterable<string>, now = Date.now()): string {
  const used = new Set(taken);
  let n = now;
  while (used.has(`${slug}--${n.toString(36)}`)) n++;
  return `${slug}--${n.toString(36)}`;
}

/** The slug a plan key belongs to. */
export const keySlug = (key: string): string => key.replace(/--[0-9a-z]+$/, "");

/** Fields that belong to one device and never travel with the account. */
export const DEVICE_FIELDS = ["offline", "eve", "weather"] as const;

/** When the plan last changed, for account sync. */
export const planAt = (trip: SavedTrip): number => trip.changedAt ?? (Date.parse(trip.savedAt) || 1);

/** A trip being saved: always newer than the copy it replaces, even if the clock went backwards. */
export function stampSave(trip: SavedTrip, prev: SavedTrip | undefined, now: number): SavedTrip {
  return { ...trip, changedAt: Math.max(now, (prev ? planAt(prev) : 0) + 1) };
}

/** Applies a change; the plan counts as changed only when a field that travels really got another value. */
export function stampPatch(trip: SavedTrip, change: Partial<SavedTrip>, now: number): SavedTrip {
  const next = { ...trip, ...change };
  const device = DEVICE_FIELDS as readonly string[];
  const before: Record<string, unknown> = { ...trip };
  const after: Record<string, unknown> = { ...next };
  const travels = Object.keys(change).some((k) => !device.includes(k) && k !== "changedAt" && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  return travels ? { ...next, changedAt: Math.max(now, planAt(trip) + 1) } : next;
}

/** A saved trip's weather: where to ask for it and the last copy of the trip day's forecast. */
export interface SavedWeather {
  /** /api/weather at the trail start and up at the goal (null without a goal height). */
  url: string;
  topUrl: string | null;
  /** The trip day's steps (forecastForDay); null while the day was past the forecast's range. */
  below: WeatherForecast | null;
  above: WeatherForecast | null;
  /** When this copy was loaded (ISO); null while there is no copy. */
  at: string | null;
}

/** What the trail screen needs to place a GPS fix on the walk, kept with the saved trip so it works offline. */
export interface SavedTrail extends WalkTrip {
  /** DIN walking time of the whole walk, minutes, no breaks (TripSummary.duration_min). */
  duration_min: number;
  goal: string;
  bbox: BBox | null;
  /** Huts, springs, viewpoints on the walk, for the way ahead in the iPhone app's Live Activity. Absent on trips saved before 22 Dec 2026. */
  stops?: TrailStop[];
  /** Walk from the trail to the parking or stop at the end, minutes, no kids pace (the walk to the trail, one way). Missing on trips saved before it existed. */
  back_min?: number;
}

/**
 * Minutes from the end of the trail back to the car or stop at this group's pace (outside review, Dec 2026:
 * trail mode's "be at the goal by" left it out). Trips saved before back_min existed: half of what the plan
 * counted on top of the trail, on the safe side (an added stop or a goal stay only makes it earlier).
 */
export function backWalkMin(trip: Pick<SavedTrip, "hikeMin" | "withKids" | "trail" | "custom">, pace: (min: number, kids: boolean) => number): number {
  const trail = trip.trail;
  if (!trail) return 0;
  const kids = trip.withKids ?? false;
  if (typeof trail.back_min === "number") return trail.back_min > 0 ? pace(trail.back_min, kids) : 0;
  // A custom route's saved duration already holds its walk back to the car.
  if (trip.custom) return 0;
  return Math.max(0, Math.ceil((trip.hikeMin - pace(trail.duration_min, kids)) / 2));
}

const KEY = "turuj-saved-trips";
const EVENT = "turuj-saved-trips";
const GONE_KEY = "turuj-saved-gone";
const EMPTY: SavedTrip[] = [];

/**
 * A list entry every page can draw: one broken entry (null, or a plan without its day, time or sun spot, e.g. from an
 * older app or a cut-off write) took down Moje výlety, every trip page and the home page (night test, 22 Dec 2026).
 * Such an entry is left out when read; the stored list is only rewritten at the next save or change.
 */
export function isSavedTrip(x: unknown): x is SavedTrip {
  if (typeof x !== "object" || x === null) return false;
  const t = x as Record<string, unknown>;
  const sun = t.sun as Record<string, unknown> | null | undefined;
  return (
    typeof t.slug === "string" &&
    t.slug !== "" &&
    typeof t.name === "string" &&
    typeof t.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(t.date) &&
    typeof t.time === "string" &&
    /^\d{1,2}:\d{2}$/.test(t.time) &&
    typeof sun === "object" &&
    sun !== null &&
    Number.isFinite(sun.lat) &&
    Number.isFinite(sun.lon)
  );
}

let cachedRaw: string | null = null;
let cachedList: SavedTrip[] = EMPTY;

function read(): SavedTrip[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  // Same string -> same array, so useSyncExternalStore doesn't loop.
  if (raw === cachedRaw) return cachedList;
  cachedRaw = raw;
  try {
    const parsed = raw ? (JSON.parse(raw) as unknown) : EMPTY;
    cachedList = Array.isArray(parsed) ? (parsed.every(isSavedTrip) ? (parsed as SavedTrip[]) : parsed.filter(isSavedTrip)) : EMPTY;
  } catch {
    cachedList = EMPTY;
  }
  return cachedList;
}

function write(list: SavedTrip[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full / blocked: nothing we can do; the UI keeps the old list.
  }
  window.dispatchEvent(new Event(EVENT));
}

let goneRaw: string | null = null;
let goneMap: Record<string, number> = {};

/** Plan keys removed on this device and when; account sync sends them so the removal reaches the other devices. */
export function readSavedGone(): Record<string, number> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(GONE_KEY);
  } catch {
    return goneMap;
  }
  if (raw === goneRaw) return goneMap;
  goneRaw = raw;
  try {
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    goneMap = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, number>) : {};
  } catch {
    goneMap = {};
  }
  return goneMap;
}

export function writeSavedGone(map: Record<string, number>) {
  try {
    localStorage.setItem(GONE_KEY, JSON.stringify(map));
  } catch {
    // Storage full / blocked: the removal is then not sent to other devices.
  }
}

export const readSavedTrips = read;

/** Writes the list as given, no stamping (the sync engine decides what the stamps are). */
export function writeSavedTrips(list: SavedTrip[]) {
  write(list);
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb); // other tabs
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/**
 * Asks the browser to keep this site's storage (the saved list, the offline pages and map tiles) when the
 * phone runs low on space; without it a browser may clear them by itself (C203). Chrome and Safari decide
 * without asking; Firefox asks the visitor, so there it is only called from a tap (saving a trip).
 */
export function keepStorage() {
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Old browser: nothing to ask.
  }
}

/** On page load: a device that already has saved trips (from before keepStorage existed, or refused once). */
export function keepStorageIfSaved() {
  if (read().length === 0 || /firefox|fxios/i.test(navigator.userAgent)) return;
  keepStorage();
}

export const tripCacheName = (slug: string) => `turuj-trip-${slug}`;

/** Plans with a reminder on this device that are gone, or now planned for another day or time. */
export function eveToCancel(before: readonly SavedTrip[], after: readonly SavedTrip[]): string[] {
  const next = new Map(after.map((t) => [planKey(t), t]));
  return before
    .filter((t) => t.eve === true)
    .filter((t) => {
      const n = next.get(planKey(t));
      return !n || n.date !== t.date || n.time !== t.time || n.hikeMin !== t.hikeMin;
    })
    .map(planKey);
}

/** The routes whose offline copy can go: removed plan keys whose route has no plan left. */
export function routesLeft(removedKeys: readonly string[], left: readonly SavedTrip[]): string[] {
  const still = new Set(left.map((t) => t.slug));
  return [...new Set(removedKeys.map(keySlug))].filter((slug) => !still.has(slug));
}

export function useSavedTrips() {
  const trips = useSyncExternalStore(subscribe, read, () => EMPTY);

  /** Saves a plan: it replaces the plan with the same key (a route's first plan has its slug as key). Newest first. */
  const save = useCallback((trip: SavedTrip) => {
    const list = read();
    const key = planKey(trip);
    write([stampSave(trip, list.find((t) => planKey(t) === key), Date.now()), ...list.filter((t) => planKey(t) !== key)]);
    const gone = readSavedGone();
    if (key in gone) {
      const rest = { ...gone };
      delete rest[key];
      writeSavedGone(rest);
    }
    keepStorage();
  }, []);

  /** Changes one plan, found by its key (planKey). */
  const patch = useCallback((key: string, change: Partial<SavedTrip>) => {
    const now = Date.now();
    write(read().map((t) => (planKey(t) === key ? stampPatch(t, change, now) : t)));
  }, []);

  /** Removes one plan, found by its key; the route's offline copy goes only with its last plan. */
  const remove = useCallback(async (key: string) => {
    const list = read();
    const trip = list.find((t) => planKey(t) === key);
    if (trip) writeSavedGone({ ...readSavedGone(), [key]: Math.max(Date.now(), planAt(trip) + 1) });
    const rest = list.filter((t) => planKey(t) !== key);
    write(rest);
    // Its evening-before reminder goes with it (outside review A51, 6 Dec 2026): a removed plan must not
    // write at 19:00. In the background; no push support or no network only leaves the reminder to expire.
    if (trip?.eve === true) void cancelEveFor(key);
    const slug = trip?.slug ?? keySlug(key);
    if (rest.some((t) => t.slug === slug)) return;
    try {
      await caches.delete(tripCacheName(slug));
    } catch {
      // No Cache API (old browser / insecure context): only the record is removed.
    }
  }, []);

  /** Changes every plan of one route (what belongs to the route, like a sent review). */
  const patchRoute = useCallback((slug: string, change: Partial<SavedTrip>) => {
    const now = Date.now();
    write(read().map((t) => (t.slug === slug ? stampPatch(t, change, now) : t)));
  }, []);

  return { trips, save, patch, patchRoute, remove };
}

/** Drops this plan's evening reminder for this phone: on the phone itself in the iPhone app, otherwise on the server. */
export async function cancelEveFor(key: string): Promise<void> {
  try {
    const { nativeApp } = await import("@/lib/nativeApp");
    if (nativeApp()) return await (await import("@/lib/eveNative")).cancelEveOnPhone(key);
    if (!("serviceWorker" in navigator)) return;
    const { currentSub, post } = await import("@/components/TrailReminders");
    const sub = await currentSub();
    if (sub) await post({ action: "eve-cancel", sub: sub.toJSON(), slug: key });
  } catch {
    // Nothing to cancel here.
  }
}
