// The way ahead on a walk (Peter, 22 Dec 2026, for the iPhone app's Live Activity): where the trail marking
// changes colour next and the next stops along the route (huts, springs, viewpoints, the goal).
// The page builds a small plan of the walk once (`livePlan`) and hands it to the app, which places each GPS fix
// on it with the phone locked (ios/Turuj/WalkGuide.swift mirrors `ahead` below; keep the two in step).
import { SAFE_MARGIN_MIN } from "@/lib/dayPlan";
import type { OnTrail, Walk } from "@/lib/onTrail";
import type { MarkColour, Poi, PoiKind } from "@/lib/tripSchema";

/** A place on or right by the walk, kept with a saved trip so the way ahead works without signal. */
export interface TrailStop {
  name: string;
  kind: PoiKind;
  lat: number;
  lon: number;
}

/** A stop this close to the walk is passed on it. Pois are picked within ~150 m by the pipeline. */
export const STOP_NEAR_M = 150;
/** Two stops of one name closer than this are one place (three "Severné skaly" points on Sitno). */
const SAME_STOP_M = 300;
/** Stops kept with a saved trip at most. */
export const MAX_STOPS = 12;
/** Stops closer than this along the walk are one spot: only one is shown. */
const SAME_SPOT_ON_WALK_M = 60;
/** Stops this close to the start or the end of the walk are where the walker already is: not "ahead". */
const AT_ENDS_M = 100;

/** Which kinds count first when a walk has more stops than MAX_STOPS: a roof, water, food, then the rest. */
const KIND_RANK: Record<PoiKind, number> = { chata: 0, utulna: 0, pramen: 1, obcerstvenie: 2, hrad: 3, vyhliadka: 4, ihrisko: 5 };

function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const kx = 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot((a.lon - b.lon) * kx, (a.lat - b.lat) * 111320);
}

/** The trip's places on the walk itself (no side trips), one per place, the goal left out (it is added from the walk). */
export function trailStops(pois: readonly Poi[], goal: string): TrailStop[] {
  const out: (TrailStop & { rank: number; pop: number })[] = [];
  for (const p of pois) {
    if (p.detour_min !== undefined || !p.name.trim() || p.name === goal) continue;
    const s = { name: p.name.trim(), kind: p.kind, lat: +p.location.lat.toFixed(5), lon: +p.location.lon.toFixed(5) };
    if (out.some((o) => o.name === s.name && metres(o, s) < SAME_STOP_M)) continue;
    out.push({ ...s, rank: KIND_RANK[p.kind] ?? 9, pop: p.pop ?? 0 });
  }
  return out
    .sort((a, b) => a.rank - b.rank || b.pop - a.pop)
    .slice(0, MAX_STOPS)
    .map(({ name, kind, lat, lon }) => ({ name, kind, lat, lon }));
}

/** A stop where the walk passes it: `m` metres and `h` (share of the walking time, 0..1) from the start. */
export interface StopOnWalk {
  name: string;
  kind: PoiKind | "ciel";
  m: number;
  h: number;
}

/**
 * Every pass of the walk by each stop, in walking order. A there-and-back walk passes a hut twice, on the way up
 * and on the way down, so it comes twice. The goal is always one of them; `stops` are expected in the order
 * trailStops gives (most useful kind first), which decides who stays when two share a spot.
 */
export function stopsOnWalk(walk: Walk, stops: readonly TrailStop[], goal: string): StopOnWalk[] {
  const totalH = walk.h[walk.h.length - 1] || 1;
  const totalM = walk.m[walk.m.length - 1];
  const out: StopOnWalk[] = [{ name: goal, kind: "ciel", m: walk.m[walk.goal], h: walk.h[walk.goal] / totalH }];
  for (const s of stops) {
    const kx = 111320 * Math.cos((s.lat * Math.PI) / 180);
    const xy = (q: { lat: number; lon: number }) => [(q.lon - s.lon) * kx, (q.lat - s.lat) * 110540];
    let pass: { k: number; t: number; d: number } | null = null;
    const flush = () => {
      if (!pass) return;
      const m = walk.m[pass.k] + (walk.m[pass.k + 1] - walk.m[pass.k]) * pass.t;
      const h = (walk.h[pass.k] + (walk.h[pass.k + 1] - walk.h[pass.k]) * pass.t) / totalH;
      // Two places at one spot (a hut and its buffet): the one that counts first (the goal, then KIND_RANK) stays.
      if (m > AT_ENDS_M && m < totalM - AT_ENDS_M && !out.some((o) => Math.abs(o.m - m) < SAME_SPOT_ON_WALK_M)) out.push({ name: s.name, kind: s.kind, m, h });
      pass = null;
    };
    for (let k = 0; k + 1 < walk.points.length; k++) {
      const [ax, ay] = xy(walk.points[k]);
      const [bx, by] = xy(walk.points[k + 1]);
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d <= STOP_NEAR_M) {
        if (!pass || d < pass.d) pass = { k, t, d };
      } else flush();
    }
    flush();
  }
  return out.sort((a, b) => a.m - b.m);
}

export interface StopAhead {
  name: string;
  kind: PoiKind | "ciel";
  inM: number;
  /** When it is reached at this group's pace. */
  at: Date;
}

export interface WayAhead {
  /** The marking to follow now (null = unmarked stretch). */
  colour: MarkColour | null;
  /** The next change of marking, metres ahead (null: the same marking to the end). */
  next: { inM: number; colour: MarkColour | null } | null;
  /** The next stops, nearest first, at most `max`. */
  stops: StopAhead[];
}

/** What comes next from a position on the walk. `walkMin` is the whole walk at this group's pace. */
export function ahead(pos: OnTrail, stops: readonly StopOnWalk[], walkMin: number, now: Date, max = 3): WayAhead {
  const next: StopAhead[] = [];
  for (const s of stops) {
    if (next.length >= max) break;
    const inM = s.m - pos.doneM;
    if (inM <= 0) continue;
    next.push({ name: s.name, kind: s.kind, inM, at: new Date(now.getTime() + Math.max(0, Math.round(walkMin * (s.h - pos.doneShare))) * 60000) });
  }
  return { colour: pos.colour, next: pos.next, stops: next };
}

const COLOURS: readonly (MarkColour | null)[] = [null, "red", "blue", "green", "yellow", "black"];

/**
 * What the app gets when a walk starts: the walk in walking order and its stops, in a few numbers.
 * Points are [lat, lon] with 5 decimals (about 1 m); `m` whole metres; `h` the share of the walking time;
 * `c` the marking of each stretch as an index of COLOURS (0 = unmarked). Times are ms since 1970.
 */
export interface LivePlan {
  v: 1;
  slug: string;
  name: string;
  goal: number;
  loop: boolean;
  points: [number, number][];
  m: number[];
  h: number[];
  c: number[];
  stops: StopOnWalk[];
  walkMin: number;
  /** Be at the goal by this time to be back SAFE_MARGIN_MIN before sunset (null: no sunset or a loop). */
  turnBy: number | null;
  /** Back by this time: SAFE_MARGIN_MIN before sunset. */
  backBy: number | null;
  sunset: number | null;
}

export const colourCode = (c: MarkColour | null) => Math.max(0, COLOURS.indexOf(c));

export function livePlan(
  trip: { slug: string; name: string; goal: string; stops?: readonly TrailStop[] },
  walk: Walk,
  walkMin: number,
  sunset: Date | null,
  /** The walk from the end of the trail back to the car or stop at this group's pace (savedTrips.backWalkMin). */
  backMin: number
): LivePlan {
  const totalH = walk.h[walk.h.length - 1] || 1;
  const goalToEnd = 1 - walk.h[walk.goal] / totalH;
  const backBy = sunset ? sunset.getTime() - SAFE_MARGIN_MIN * 60000 : null;
  // The same time as onTrail.timing's latestAtGoal: the way back rounded up, the walk to the car added, the time rounded down to 5 minutes.
  const turnBy =
    backBy !== null && !walk.loop ? Math.floor((backBy - (Math.ceil(walkMin * goalToEnd) + backMin) * 60000) / 300000) * 300000 : null;
  return {
    v: 1,
    slug: trip.slug,
    name: trip.name.slice(0, 80),
    goal: walk.goal,
    loop: walk.loop,
    points: walk.points.map((p) => [+p.lat.toFixed(5), +p.lon.toFixed(5)]),
    m: walk.m.map((x) => Math.round(x)),
    h: walk.h.map((x) => +(x / totalH).toFixed(4)),
    c: walk.colour.map(colourCode),
    stops: stopsOnWalk(walk, trip.stops ?? [], trip.goal).map((s) => ({ ...s, name: s.name.slice(0, 40), m: Math.round(s.m), h: +s.h.toFixed(4) })),
    walkMin: Math.round(walkMin),
    turnBy,
    backBy,
    sunset: sunset ? sunset.getTime() : null,
  };
}
