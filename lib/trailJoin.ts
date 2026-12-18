/**
 * Where a parking spot or a stop meets the trail. A parking up the valley
 * doesn't send you back down to the official start: you join the trail at
 * its nearest point and skip the stretch below it, both ways.
 */
import { haversineM, nearestOnPath } from "@/lib/geo";
import type { PathHit } from "@/lib/geo";
import { stepHours } from "@/lib/tripProfile";
import type { LatLng } from "@/lib/types";

/** [lon, lat, ele] as in the trip files. */
type PathPoint = readonly [number, number, number | null, ...unknown[]];

export interface TrailJoin {
  /** Where the walk from the car (or the stop) reaches the trail. */
  location: LatLng;
  /** Straight line from the parking or stop to that point, metres. */
  walk_m: number;
  /** Share of the trail's walking time skipped before that point on the way out, 0..1. */
  skip_out: number;
  /** ...and after it on the way back (there-and-back trails), 0..1. */
  skip_back: number;
  /** Trail metres skipped in all. */
  skip_m: number;
  /** Climb skipped, metres. */
  skip_ascent_m: number;
  /** Set when the join was found on the stored walk: keep its first `walk_cut` + 1 points, then the join. */
  walk_cut?: number;
  /** A loop left before it closes, where the car is nearer: that point and the straight line to the car, metres. */
  exit?: LatLng;
  exit_walk_m?: number;
}

/** A loop is walked at least this share round (Peter 16 Dec 2026: "more like 8/9ths of a loop"). */
const LOOP_MIN_SHARE = 8 / 9;
/** Getting off a loop may leave you at most this much further from the car than where you got on. */
const EXIT_SLACK_M = 100;
/** How much more a metre between the car and the loop counts than a metre on it. */
const APPROACH_WEIGHT = 1.5;

/** The stored walk on paths ([lon, lat] points, metres in all). */
interface StoredWalk {
  line: readonly (readonly [number, number])[];
  m: number;
}

/** A walk point this close to the trail is on it. */
const TOUCH_M = 25;

/** Joining part-way must save at least this much walking to the trail, or we keep the official start. */
const MIN_SAVING_M = 100;

/**
 * The join point for a place `walkM` metres (straight line) from the trail
 * start, or null when the start itself is the sensible way in. Loops keep
 * their full length (you walk the whole loop from wherever you join).
 */
export function trailJoin(path: readonly PathPoint[], place: LatLng, walkM: number, loop: boolean, walk?: StoredWalk | null): TrailJoin | null {
  if (path.length < 2) return null;
  const pts = path.map((q) => ({ lat: q[1], lon: q[0] }));
  if (loop) return loopJoin(pts, place, walkM, walk);
  const near = nearestOnPath(pts, place);
  // At (or before) the first point, or no real saving: the official start it is.
  const straight = !near || (near.i === 0 && near.t === 0) || near.distanceM > walkM - MIN_SAVING_M ? null : near;

  // The stored walk often heads for the start but meets the trail on the way, then follows it
  // down to the start (Peter: "sends you to the start instead of cutting"). Join where it first
  // meets the trail when that is further up than the straight-line join.
  const touch = walk ? firstTouch(pts, walk) : null;
  const useTouch = touch && alongM(pts, touch.hit) >= MIN_SAVING_M && (!straight || touch.hit.i + touch.hit.t > straight.i + straight.t);
  const hit = useTouch ? touch.hit : straight;
  if (!hit) return null;
  const cut = useTouch ? { walk_cut: touch.k } : {};

  const location = { lat: Number(hit.point.lat.toFixed(6)), lon: Number(hit.point.lon.toFixed(6)) };
  const walk_m = Math.round(useTouch ? touch.walkedM + hit.distanceM : hit.distanceM);

  // Heights with gaps filled from the last known one.
  let last = path.find((p) => p[2] !== null)?.[2] ?? 0;
  const ele = path.map((p) => (last = p[2] ?? last));
  let up = 0;
  let down = 0;
  let total = 0;
  let along = 0;
  let climb = 0;
  for (let i = 1; i < path.length; i++) {
    const m = haversineM(pts[i - 1], pts[i]);
    const rise = ele[i] - ele[i - 1];
    const out = stepHours(m, rise);
    const back = stepHours(m, -rise);
    total += out + back;
    // Whole segments before the hit, plus the part of the hit segment before it.
    const share = i - 1 < hit.i ? 1 : i - 1 === hit.i ? hit.t : 0;
    if (share > 0) {
      up += stepHours(m * share, rise * share);
      down += stepHours(m * share, -rise * share);
      along += m * share;
      climb += Math.max(0, rise * share);
    }
  }
  if (total <= 0) return null;
  return {
    location,
    walk_m,
    skip_out: up / total,
    skip_back: down / total,
    skip_m: Math.round(2 * along),
    skip_ascent_m: Math.round(climb),
    ...cut,
  };
}

/**
 * A loop from a car park (Peter 16 Dec 2026, Skalka: "for a human, the start is the parking spot"): walk from the
 * car onto the loop where it is nearest, go round, and head back to the car from the point nearest to it, not on
 * to the loop's own start. Picks where to get on and off so the walk is shortest while at least LOOP_MIN_SHARE of
 * the loop is walked. Null when the loop's own start is the best way in and out.
 */
function loopJoin(pts: readonly LatLng[], car: LatLng, walkM: number, walk?: StoredWalk | null): TrailJoin | null {
  const n = pts.length;
  if (n < 3) return null;
  const seg = pts.slice(1).map((p, i) => haversineM(pts[i], p));
  const total = seg.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  const at = [0];
  for (const m of seg) at.push(at[at.length - 1] + m);
  const toCar = pts.map((p) => haversineM(p, car));
  // From the loop's start, all the way round: the walk as the trip file has it.
  let best = { cost: APPROACH_WEIGHT * 2 * walkM + total, e: 0, x: n - 1, walked: total };
  // A stored walk on paths fixes where you get on (it is drawn to there): only where you get off is picked.
  const end = walk?.line.length ? walk.line[walk.line.length - 1] : null;
  const fixed = end ? nearestIndex(pts, { lat: end[1], lon: end[0] }) : -1;
  // You get on where the loop is nearest the car (Peter 17 Dec 2026, Posed: parked by the loop, the walk went 300 m
  // off to get on elsewhere and skip a stretch, which read as a broken route). Only where you get off is picked.
  const nearest = toCar.indexOf(Math.min(...toCar.slice(0, n - 1)));
  for (let e = 0; e < n - 1; e++) {
    if (fixed >= 0 && e !== fixed % (n - 1)) continue;
    for (let x = 0; x < n; x++) {
      if (fixed < 0 && e !== nearest) continue;
      // Off again only near the car too: a long walk back across country to skip a stretch is no shortcut.
      if (x % (n - 1) !== e && toCar[x] > toCar[e] + EXIT_SLACK_M) continue;
      const walked = x > e ? (x === n - 1 && e === 0 ? total : at[x] - at[e]) : total - at[e] + at[x];
      if (walked < LOOP_MIN_SHARE * total - 1e-6 || walked > total + 1e-6) continue;
      // A metre to or from the car counts more than one on the loop: it is getting there, not the walk.
      const cost = APPROACH_WEIGHT * (toCar[e] + toCar[x]) + walked;
      if (cost < best.cost - 1e-6) best = { cost, e, x, walked };
    }
  }
  if (best.cost > APPROACH_WEIGHT * 2 * walkM + total - MIN_SAVING_M) return null;
  const loc = (p: LatLng) => ({ lat: Number(p.lat.toFixed(6)), lon: Number(p.lon.toFixed(6)) });
  // Skipping a few metres is not worth a second leg to the car: round the whole loop then.
  if (best.x % (n - 1) !== best.e && total - best.walked < MIN_SAVING_M) best = { ...best, x: best.e, walked: total };
  const skipped = total - best.walked;
  const off = best.x !== best.e && skipped > 0;
  return {
    location: loc(pts[best.e]),
    walk_m: Math.round(toCar[best.e]),
    skip_out: 0,
    skip_back: skipped / total,
    skip_m: Math.round(skipped),
    skip_ascent_m: 0,
    ...(off || best.x !== best.e ? { exit: loc(pts[best.x]), exit_walk_m: Math.round(toCar[best.x]) } : {}),
  };
}

function nearestIndex(pts: readonly LatLng[], p: LatLng): number {
  let best = 0;
  for (let i = 1; i < pts.length; i++) if (haversineM(pts[i], p) < haversineM(pts[best], p)) best = i;
  return best;
}

/** The first point of the walk that is on the trail, with the metres walked to get there. */
function firstTouch(pts: readonly LatLng[], walk: StoredWalk): { k: number; hit: PathHit; walkedM: number } | null {
  let walkedM = 0;
  for (let k = 0; k < walk.line.length; k++) {
    const q = { lat: walk.line[k][1], lon: walk.line[k][0] };
    if (k > 0) walkedM += haversineM({ lat: walk.line[k - 1][1], lon: walk.line[k - 1][0] }, q);
    const hit = nearestOnPath(pts, q);
    if (hit && hit.distanceM <= TOUCH_M) return { k, hit, walkedM };
  }
  return null;
}

/** Trail metres from the start to a hit. */
function alongM(pts: readonly LatLng[], hit: PathHit): number {
  let m = 0;
  for (let i = 0; i < hit.i; i++) m += haversineM(pts[i], pts[i + 1]);
  return hit.i + 1 < pts.length ? m + hit.t * haversineM(pts[hit.i], pts[hit.i + 1]) : m;
}

/** The trail's walking time without the skipped part, rounded to 5 min. */
export function joinedMinutes(trailMin: number, skip: Pick<TrailJoin, "skip_out" | "skip_back"> | null): number {
  if (!skip) return trailMin;
  return Math.max(5, Math.round((trailMin * (1 - skip.skip_out - skip.skip_back)) / 5) * 5);
}
