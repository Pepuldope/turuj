import { planDay, SAFE_MARGIN_MIN } from "@/lib/dayPlan";
import { isoDate, shortDate, weekdayName } from "@/lib/days";
import type { Lang } from "@/lib/lang";
import { langPath } from "@/lib/lang";
import type { NativeApp } from "@/lib/nativeApp";
import { stillPlanned } from "@/lib/nextPlan";
import type { SavedTrip } from "@/lib/savedTrips";
import { planKey } from "@/lib/savedTrips";
import { clock } from "@/lib/zoned";

// The iPhone app's Home Screen widget (ios/TurujWidgets) shows the next saved trip. Saved trips live in this page's
// storage, which the widget can't read, so the page hands the app what the widget shows ("widget.set", Bridge.swift)
// and the app keeps it on the phone: the widget then works with no signal and without the app running
// (Peter, 22 Dec 2026). Times are Slovak wall-clock text, ready to show; the widget itself only works out which
// trip is next and the day word ("dnes", "zajtra", "o 5 dní") as days pass.

/** At most this many plans go to the widget: enough for it to move on to the next one as days pass. */
export const WIDGET_TRIPS = 6;

/** One plan as the widget shows it. Mirrors `NextTrip` in ios/Shared/NextTrips.swift: change both together. */
export interface WidgetTrip {
  key: string;
  name: string;
  /** The trip's day, "2026-12-27". */
  date: string;
  /** "sobota" / "Saturday". */
  weekday: string;
  /** "27. 12." / "27 Dec". */
  day: string;
  /** When to leave home, or with no ride the start of the walk ("07:30"). */
  leave: string;
  /** `leave` is leaving home (a ride first), not the start of the walk. */
  ride: boolean;
  /** Sunset less the safety margin (SAFE_MARGIN_MIN): the latest to be off the trail. */
  offBy: string | null;
  sunset: string | null;
  /** Our page a tap opens: that plan in Moje výlety, which opens it with its own day, start and stops. */
  url: string;
}

export interface WidgetFeed {
  v: 1;
  lang: Lang;
  trips: WidgetTrip[];
}

/** The plans still ahead, nearest first (the same order as the home page's "Váš plán"), as the widget shows them. */
export function widgetFeed(trips: readonly SavedTrip[], lang: Lang, now: Date = new Date()): WidgetFeed {
  const today = isoDate(now);
  const ahead = trips
    .filter((t) => stillPlanned(t, today))
    .slice()
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.time !== b.time ? (a.time < b.time ? -1 : 1) : a.savedAt > b.savedAt ? -1 : 1))
    .slice(0, WIDGET_TRIPS);
  return { v: 1, lang, trips: ahead.map((t) => widgetTrip(t, lang)) };
}

function widgetTrip(trip: SavedTrip, lang: Lang): WidgetTrip {
  const transit = trip.transit ?? false;
  const plan = planDay({
    date: trip.date,
    start: trip.time,
    driveMin: trip.driveMin,
    hikeMin: trip.hikeMin,
    location: trip.sun,
    travelMode: transit ? "transit" : "auto",
    approx: transit && !trip.fixed,
    fixed: trip.fixed ?? null,
  });
  const key = planKey(trip);
  return {
    key,
    name: trip.name.slice(0, 60),
    date: trip.date,
    weekday: weekdayName(trip.date, lang),
    day: shortDate(trip.date, lang),
    // With real train times the day starts at the train's departure, as the trip page shows it.
    leave: plan ? clock(plan.segments[0].start) : trip.time,
    ride: trip.driveMin !== null,
    offBy: plan ? clock(plan.sunset.getTime() - SAFE_MARGIN_MIN * 60_000) : null,
    sunset: plan ? clock(plan.sunset) : null,
    url: `${langPath(lang, "/ulozene")}?otvorit=${encodeURIComponent(key)}`,
  };
}

/** Whether this app build has the widget (1.0 has none: then nothing is sent). */
export function hasWidget(app: NativeApp | null): boolean {
  return !!app?.features?.includes("widget");
}

let lastSent: string | null = null;

/** Hands the feed to the app when it changed since the last time on this page. Quiet on failure: the widget keeps what it had. */
export async function sendWidgetFeed(app: NativeApp | null, feed: WidgetFeed): Promise<boolean> {
  if (!hasWidget(app)) return false;
  const json = JSON.stringify(feed);
  if (json === lastSent) return false;
  lastSent = json;
  try {
    await app!.call("widget.set", feed as unknown as Record<string, unknown>);
    return true;
  } catch {
    lastSent = null;
    return false;
  }
}

/** For tests: forget what was sent. */
export function resetWidgetFeed() {
  lastSent = null;
}
