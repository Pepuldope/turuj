/**
 * EXPERIMENT (preview only, Peter 12 Dec 2026): the trip page turned round. First the car parks round a place,
 * then every route you can walk from the one you pick (a loop from any car park on it, a there-and-back from any
 * car park by its way up), then the stops near those routes, then the day. Built in the browser from the trip
 * files of the place's routes (public/data/trips/<slug>.json), so no route is lost and nothing new is stored.
 */
import { haversineM } from "@/lib/geo";
import type { LatLng } from "@/lib/types";
import type { Parking, PoiKind, TripDetail } from "@/lib/tripSchema";

/** A car park this close to a route's line can start it (walking over to the line). */
export const JOIN_M = 220;
/** Two car parks this close are one. */
const SAME_PARK_M = 90;
/** Car parks this close together are one parking spot to choose (Skalka has three within 200 m). */
const SPOT_M = 260;
/** A stop this close to a route's line is on that route. */
export const PASS_M = 160;
/** A there-and-back joined so close to the goal leaves no walk worth the name. */
const MIN_LEFT_M = 600;
/** Two options from one car park sharing this much of their line both ways are the same walk. */
const SAME_WALK = 0.8;

export interface PfStop {
  id: string;
  kind: PoiKind;
  name: string;
  location: LatLng;
}

export interface PfOption {
  /** Unique within the page: route slug + car park. */
  key: string;
  /** The route's own page. */
  slug: string;
  /** The route's name on the old page ("Hlavná cesta", "Kratšia"...). */
  label: string;
  loop: boolean;
  /** The walk from where it joins, in walking order, [lat, lon]. A there-and-back: the way up only. */
  line: [number, number][];
  /** From the car park to the line, metres (straight). */
  approachM: number;
  min: number;
  m: number;
  ascentM: number;
  /** A there-and-back joined part way up: shorter than the route's own numbers (estimated). */
  partial: boolean;
  /** Ids of the stops it passes, in walking order. */
  stops: string[];
  /** Where the car park sits in the route's own parking list (its page's "Kde zaparkovať"); null: not in it. */
  parkIndex: number | null;
  startName: string;
}

export interface PfPark {
  id: string;
  name: string;
  location: LatLng;
  fee: boolean | null;
  /** Straight line to the goal, metres. */
  goalM: number;
  /** Which side of the goal, as a word ("na juhu"). */
  side: string;
  options: PfOption[];
}

export interface PfModel {
  goal: { name: string; location: LatLng; kind: string };
  parks: PfPark[];
  /** Routes no car park reaches: only by bus or on foot. Kept, so nothing is lost. */
  noCar: PfOption[];
  stops: PfStop[];
}

const ll = (p: [number, number] | [number, number, unknown]): LatLng => ({ lat: p[1] as number, lon: p[0] as number });

/** Metres between two [lat, lon] pairs. */
const dPair = (a: [number, number], b: [number, number]) => haversineM({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] });

/** Length of a [lat, lon] line, metres. */
export function lineM(line: [number, number][]): number {
  let m = 0;
  for (let i = 1; i < line.length; i++) m += dPair(line[i - 1], line[i]);
  return m;
}

/** The nearest vertex of a line to a point: its index and distance (vertices are ~10-30 m apart). */
export function nearestVertex(line: [number, number][], p: LatLng): { i: number; m: number } {
  let best = { i: 0, m: Infinity };
  for (let i = 0; i < line.length; i++) {
    const m = haversineM({ lat: line[i][0], lon: line[i][1] }, p);
    if (m < best.m) best = { i, m };
  }
  return best;
}

/** A loop walked from vertex i: i..end then 1..i (the first and last points are the same place). */
export function rotateLoop(line: [number, number][], i: number): [number, number][] {
  if (i <= 0 || i >= line.length - 1) return line.slice();
  const closed = dPair(line[0], line[line.length - 1]) < 60;
  const tail = closed ? line.slice(1, i + 1) : line.slice(0, i + 1);
  return [...line.slice(i), ...tail];
}

/** Share of line a's points that lie within `m` of line b. */
export function overlap(a: [number, number][], b: [number, number][], m = 40): number {
  if (a.length === 0) return 0;
  const step = Math.max(1, Math.floor(a.length / 80));
  let n = 0;
  let near = 0;
  for (let i = 0; i < a.length; i += step) {
    n++;
    if (nearestVertex(b, { lat: a[i][0], lon: a[i][1] }).m <= m) near++;
  }
  return near / n;
}

const SIDES = ["na severe", "na severovýchode", "na východe", "na juhovýchode", "na juhu", "na juhozápade", "na západe", "na severozápade"];

/** "na juhu" of the goal, by compass bearing. */
export function sideOf(goal: LatLng, p: LatLng): string {
  const y = p.lat - goal.lat;
  const x = (p.lon - goal.lon) * Math.cos((goal.lat * Math.PI) / 180);
  const deg = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
  return SIDES[Math.round(deg / 45) % 8];
}

interface RawPark {
  key: string;
  osm: string | null;
  name: string | null;
  location: LatLng;
  fee: boolean | null;
  /** The route start it serves, for a name when OSM has none. */
  startName: string;
  walkM: number;
}

function parksOf(trip: TripDetail): RawPark[] {
  const all = [trip.parking, ...(trip.parking_alternatives ?? [])].filter((p): p is Parking => p != null);
  return all.map((p) => ({
    key: p.osm ?? `${p.location.lat.toFixed(5)},${p.location.lon.toFixed(5)}`,
    osm: p.osm ?? null,
    name: p.name,
    location: p.location,
    fee: p.fee,
    startName: trip.start.name,
    walkM: p.walk_m,
  }));
}

/** The route's own parking list index of a car park (same OSM object, or within SAME_PARK_M). */
function parkIndexIn(trip: TripDetail, park: { osm: string | null; location: LatLng }): number | null {
  const all = [trip.parking, ...(trip.parking_alternatives ?? [])].filter((p): p is Parking => p != null);
  const i = all.findIndex((p) => (park.osm && p.osm === park.osm) || haversineM(p.location, park.location) < SAME_PARK_M);
  return i >= 0 ? i : null;
}

/** The trip's full walking line as [lat, lon]: a loop's whole ring, a there-and-back's way up. */
function upLine(trip: TripDetail): [number, number][] {
  const path = trip.path.map(([lon, lat]) => [lat, lon] as [number, number]);
  return trip.route === "okruh" ? path : path.slice(0, Math.max(2, trip.turnaround_index + 1));
}

/** Stops passed by a line, in walking order. */
function stopsOn(line: [number, number][], stops: PfStop[]): string[] {
  return stops
    .map((s) => ({ s, hit: nearestVertex(line, s.location) }))
    .filter((x) => x.hit.m <= PASS_M)
    .sort((a, b) => a.hit.i - b.hit.i)
    .map((x) => x.s.id);
}

/** Walking minutes for a straight approach (1.3 x for the real way, 4 km/h), there and back. */
const approachMin = (m: number) => Math.round(((m * 1.3) / 4000) * 60 * 2);

/**
 * The model for one place: `main` is the place's main trip file (with `routes`), `files` every route's own file
 * (the main one included). Files that failed to load are simply missing.
 */
export function buildParkFirst(main: TripDetail, files: TripDetail[]): PfModel {
  const goal = main.destination.location;
  // Every stop any route of the place lists, once (by OSM id, else name + place).
  const stopMap = new Map<string, PfStop>();
  for (const f of files)
    for (const p of f.pois ?? []) {
      const id = p.osm ?? `${p.name}@${p.location.lat.toFixed(4)},${p.location.lon.toFixed(4)}`;
      if (!stopMap.has(id)) stopMap.set(id, { id, kind: p.kind, name: p.name, location: p.location });
    }
  const stops = [...stopMap.values()];

  // Every car park any route offers, merged when they are the same place.
  const raw: RawPark[] = files.flatMap(parksOf);
  const merged: RawPark[] = [];
  for (const p of raw) {
    const same = merged.find((q) => (p.osm && q.osm === p.osm) || haversineM(p.location, q.location) < SAME_PARK_M);
    if (!same) merged.push({ ...p });
    else if (!same.name && p.name) same.name = p.name;
  }

  const order = (main.routes ?? []).map((r) => r.slug);
  const byOrder = (s: string) => {
    const i = order.indexOf(s);
    return i < 0 ? 99 : i;
  };
  const sorted = [...files].sort((a, b) => byOrder(a.slug) - byOrder(b.slug));
  const label = (f: TripDetail) => main.routes?.find((r) => r.slug === f.slug)?.route_label ?? (f.variant_of ? f.start.name : "Hlavná cesta");

  const perPark = merged.map((p) => {
    const options: PfOption[] = [];
    for (const f of sorted) {
      const line = upLine(f);
      if (line.length < 2) continue;
      const loop = f.route === "okruh";
      // A car park the route lists itself starts it however far off its line (the route's page walks you over).
      const own = parkIndexIn(f, p);
      const near = nearestVertex(line, p.location);
      const hit = near.m <= JOIN_M ? near : own !== null && p.walkM <= 1500 ? { i: 0, m: p.walkM } : null;
      if (!hit) continue;
      let walk: [number, number][];
      let partial = false;
      let min = f.duration_min;
      let m = f.distance_m;
      let ascentM = f.ascent_m;
      if (loop) {
        walk = rotateLoop(line, hit.i);
      } else {
        walk = line.slice(hit.i);
        const all = lineM(line);
        const left = lineM(walk);
        if (left < MIN_LEFT_M) continue;
        // Joined past half way up: a short stroll from near the top, not this route (Peter: no "park at the top and do nothing").
        if (left < all * 0.5) continue;
        if (hit.i > 0 && all - left > 150) {
          partial = true;
          const share = left / all;
          min = Math.round((f.duration_min * share) / 5) * 5;
          m = Math.round(f.distance_m * share);
          // The climb left: from the join's height to the top, from the path's own heights where known.
          const eleAt = f.path[hit.i]?.[2];
          const top = f.path[Math.min(f.turnaround_index, f.path.length - 1)]?.[2];
          ascentM = typeof eleAt === "number" && typeof top === "number" ? Math.max(0, Math.round(top - eleAt)) : Math.round(f.ascent_m * share);
        }
      }
      const approach = Math.round(hit.m);
      options.push({
        key: `${f.slug}@${p.key}`,
        slug: f.slug,
        label: label(f),
        loop,
        line: walk,
        approachM: approach,
        min: min + approachMin(approach),
        m: m + approach * 2,
        ascentM,
        partial,
        stops: stopsOn(walk, stops),
        parkIndex: own,
        startName: f.start.name,
      });
    }
    // How much a route counts this car park as its own: its first choice (0) beats an alternative.
    const rank = Math.min(99, ...options.map((o) => o.parkIndex ?? 50));
    return { p, options, rank };
  });

  // Car parks next to each other are one spot: the routes' favourite car park stands for it.
  const spots: (typeof perPark)[] = [];
  for (const x of [...perPark].filter((x) => x.options.length > 0).sort((a, b) => a.rank - b.rank)) {
    const spot = spots.find((s) => haversineM(s[0].p.location, x.p.location) < SPOT_M);
    if (spot) spot.push(x);
    else spots.push([x]);
  }

  const parks: PfPark[] = spots.map((members) => {
    const head = members[0].p;
    // Per route, the best way in from any car park of the spot: one the route's page knows, then the shortest walk over.
    const best = new Map<string, PfOption>();
    for (const { options } of members)
      for (const o of options) {
        const had = best.get(o.slug);
        const better = !had || (had.parkIndex === null && o.parkIndex !== null) || ((had.parkIndex === null) === (o.parkIndex === null) && o.approachM < had.approachM);
        if (better) best.set(o.slug, o);
      }
    // The same walk twice from one spot (a loop that is also another route's loop): keep the first (main first).
    const kept: PfOption[] = [];
    for (const o of [...best.values()].sort((a, b) => byOrder(a.slug) - byOrder(b.slug))) {
      const dup = kept.find((k) => k.loop === o.loop && overlap(o.line, k.line) >= SAME_WALK && overlap(k.line, o.line) >= SAME_WALK);
      if (!dup) kept.push(o);
    }
    kept.sort((a, b) => a.min - b.min);
    // OSM's name; else the start of a route that parks here first; else where it is.
    const osmName = members.find((m) => m.p.name)?.p.name ?? null;
    const startOf = kept.find((o) => o.parkIndex === 0 && o.approachM < 300)?.startName ?? null;
    const goalM0 = haversineM(head.location, goal);
    const named = osmName ?? (startOf ? (/parkovisko/i.test(startOf) ? startOf : `Parkovisko ${startOf}`) : goalM0 < 600 ? "Parkovisko pri cieli" : `Parkovisko ${sideOf(goal, head.location)}`);
    const fees = members.map((m) => m.p.fee);
    return {
      id: head.key,
      name: named,
      location: head.location,
      // Free when any car park of the spot is known to be free.
      fee: fees.includes(false) ? false : fees.includes(true) ? true : null,
      goalM: Math.round(haversineM(head.location, goal)),
      side: sideOf(goal, head.location),
      options: kept,
    };
  });

  const withRoutes = parks.filter((p) => p.options.length > 0);
  // Two car parks named alike ("Parkovisko Koliba" twice): tell them apart by side.
  const names = new Map<string, number>();
  for (const p of withRoutes) names.set(p.name, (names.get(p.name) ?? 0) + 1);
  for (const p of withRoutes) if ((names.get(p.name) ?? 0) > 1) p.name = `${p.name} (${p.side.replace(/^na /, "")})`;
  // Most routes first, then nearest to the goal.
  withRoutes.sort((a, b) => b.options.length - a.options.length || a.goalM - b.goalM);

  const reached = new Set(withRoutes.flatMap((p) => p.options.map((o) => o.slug)));
  const noCar: PfOption[] = sorted
    .filter((f) => !reached.has(f.slug))
    .map((f) => {
      const line = upLine(f);
      return {
        key: `${f.slug}@bus`,
        slug: f.slug,
        label: label(f),
        loop: f.route === "okruh",
        line,
        approachM: 0,
        min: f.duration_min,
        m: f.distance_m,
        ascentM: f.ascent_m,
        partial: false,
        stops: stopsOn(line, stops),
        parkIndex: null,
        startName: f.start.name,
      };
    });

  return { goal: { name: main.destination.name, location: goal, kind: main.destination.kind }, parks: withRoutes, noCar, stops };
}

/** The stop ids any option of the model passes: only those are worth offering as "what do you want to see". */
export function stopsOnAnyRoute(model: PfModel): Set<string> {
  return new Set([...model.parks.flatMap((p) => p.options.flatMap((o) => o.stops)), ...model.noCar.flatMap((o) => o.stops)]);
}

export { ll as lonLatToLatLng };
