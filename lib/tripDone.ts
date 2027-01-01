/**
 * The numbers and the photo of the "done" screen after a trip (Peter 1 Jan 2027, design A round 2,
 * story/2027-01-01-after-trip-canvas): the recorded walk's own numbers in the iPhone app, else the plan's.
 * Pure, for the test.
 */
import { buildWalk } from "@/lib/onTrail";
import type { SavedTrip } from "@/lib/savedTrips";
import type { NativeTrack } from "@/lib/nativeApp";
import { isoDayOf } from "@/lib/eve";
import { routeTrip } from "@/lib/visits";
import type { Visit } from "@/lib/visits";

export interface DoneNumbers {
  /** Metres walked (or planned); null when the plan kept no path (trips saved before the trail was kept). */
  distanceM: number | null;
  /** Walking minutes. */
  minutes: number;
  /** Metres climbed; null when not known. */
  ascentM: number | null;
  /** Where they come from: the app's recording, or the saved plan. */
  from: "walk" | "plan";
}

/** Height gained along the heights in walking order, ignoring wobbles under `step` metres (height data is noisy). */
export function climb(heights: readonly (number | null)[], step = 5): number {
  let up = 0;
  let ref: number | null = null;
  for (const e of heights) {
    if (e === null) continue;
    if (ref === null) ref = e;
    else if (e > ref + step) {
      up += e - ref;
      ref = e;
    } else if (e < ref - step) ref = e;
  }
  return Math.round(up);
}

/** The plan's numbers: the walk's length and climb from the saved path (there and back, or the loop), the planned walking time. */
export function planNumbers(trip: Pick<SavedTrip, "hikeMin" | "trail">): DoneNumbers {
  const trail = trip.trail;
  const walk = trail ? buildWalk(trail) : null;
  if (!trail || !walk) return { distanceM: null, minutes: trip.hikeMin, ascentM: null, from: "plan" };
  const heights = trail.path.map((p) => p[2] ?? null);
  const order = trail.route === "okruh" ? heights : [...heights, ...[...heights].reverse().slice(1)];
  return { distanceM: Math.round(walk.m[walk.m.length - 1]), minutes: trip.hikeMin, ascentM: climb(order), from: "plan" };
}

/** A finished recording's numbers. */
export function walkNumbers(t: Pick<NativeTrack, "distanceM" | "ascentM" | "startedAt" | "endedAt">, now = Date.now()): DoneNumbers {
  return {
    distanceM: Math.round(t.distanceM),
    minutes: Math.max(0, Math.round(((t.endedAt ?? now) - t.startedAt) / 60_000)),
    ascentM: t.ascentM >= 10 ? Math.round(t.ascentM) : null,
    from: "walk",
  };
}

/**
 * The photo over the whole screen: the card thumbnail is 250 px wide on Wikimedia Commons, too soft for a phone's
 * height, so its 960 px size (one of Commons' standard thumbnail widths, which are cached and load fast). Other photos
 * (Mapillary) come as they are.
 */
export function bigPhoto(thumb: string | null): string | null {
  if (!thumb) return null;
  return thumb.includes("/250px-") ? thumb.replace("/250px-", "/960px-") : thumb;
}

/** The walk recorded on a visit's day on its route (the app records under the route's trip slug), if any. */
export function walkOfVisit<W extends Pick<NativeTrack, "slug" | "startedAt">>(walks: readonly W[], visit: Pick<Visit, "slug" | "route" | "date">): W | undefined {
  return walks.find((w) => isoDayOf(w.startedAt) === visit.date && (routeTrip(visit.route) === w.slug || visit.slug === w.slug));
}

/** The walks no visit stands for (recorded before the done screen, or the visit was removed): listed on their own. */
export function walksWithoutVisit<W extends Pick<NativeTrack, "slug" | "startedAt">>(walks: readonly W[], visits: readonly Pick<Visit, "slug" | "route" | "date">[]): W[] {
  return walks.filter((w) => !visits.some((v) => walkOfVisit([w], v)));
}
