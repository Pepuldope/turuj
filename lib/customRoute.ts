// Custom routes ("Vlastná trasa", Peter 22 Dec 2026): the visitor picks places on a place's footpath map, and the
// phone makes a loop from the car park through them. The whole planner runs in the browser from one small file per
// place (public/data/paths/<file>.json), so it is free and works offline.
//
// Rules Peter set on the design (22 Dec 2026):
// - only WHICH points are picked matters, never the order: the same set always gives the same route;
// - no figure 8s: of many loops through the points, the roundest one that doesn't walk a path twice or run beside
//   itself wins (the same judgement as the weekly pipeline's walks round a place, pipeline/trips.py _walk_score);
// - the route's time is simply how big it is (no time chips).

/** One place's footpath map, in metres east (x) and south (y) of `origin`. */
export interface PathData {
  v: 1;
  origin: { lat: number; lon: number };
  /** [x, y, height m] */
  nodes: [number, number, number][];
  /**
   * [from, to, length m, class 0-5 (path … road), inner points [x, y, x, y …], trail colour 0 none 1 red 2 blue 3 green
   * 4 yellow, flags (optional): EDGE_ONEWAY | EDGE_ALPINE | EDGE_STEPS | EDGE_CLOSED]
   */
  edges: Edge[];
  /** Places: kind, name, x, y, popularity, 1 = well known (always shown) */
  pts: { k: string; n: string; x: number; y: number; p: number; m: number }[];
  /** Public car parks round the place (name, spaces when known), for the first step. */
  parks?: { n: string | null; x: number; y: number; cap: number | null; fee: string | null; at?: [number, number]; min?: number }[];
  /** Bus and tram stops round the place. */
  stops?: { n: string; x: number; y: number; tram: boolean; train?: boolean; at?: [number, number]; min?: number }[];
  // parks and stops from pipeline/pathmaps.py: `at` = where they meet the path map when over 30 m off (a big car park
  // drawn as an area), `min` = walking minutes from there to the goal, the quickest way.
  /** Closure rule id (data/closure-rules.json) -> the edges it covers (built for every place by pipeline/pathmaps.py). */
  closures?: Record<string, number[]>;
}

export type Edge = [number, number, number, number, number[], number] | [number, number, number, number, number[], number, number];

/** Walkable only from the edge's first node to its second (a one-way trail: Slovenský raj gorges, some ladders). */
export const EDGE_ONEWAY = 1;
/** A marked T4-T5 trail: chains, scrambling. Walked when picked, never to save a few minutes. */
export const EDGE_ALPINE = 2;
/** Steps or ladders. */
export const EDGE_STEPS = 4;
/** A closure rule covers it; which one is in `closures`. */
export const EDGE_CLOSED = 8;
const flagsOf = (e: Edge) => e[6] ?? 0;

export interface PlannerOptions {
  /** Closure rules in force today (lib/closures decides): their edges are left out of the map. */
  closedRules?: string[];
}

export interface Walk {
  /** The line, in metres. */
  line: [number, number][];
  /** Stretches on a marked trail: colour 1-4 and its line. */
  marked: { colour: number; line: [number, number][] }[];
  len: number;
  up: number;
  min: number;
  /** Distance along the walk and height, for the profile. */
  profile: [number, number][];
  /** Metres per trail colour. */
  trail: Record<number, number>;
  nodes: number[];
  edges: Set<number>;
  uses: Map<number, number>;
  round: number;
  again: number;
  /** A loop's stem: metres walked out from the car and back the same way before and after the circle (a "pinhead"). */
  stem: number;
  /** Where the circle starts and ends in `line` (the whole line when there is no stem), for direction arrows. */
  circle: [number, number];
  /** Times the walk crosses or touches itself (a figure 8's waist). */
  cross: number;
  /** Metres on marked T4-T5 trails (chains) and on steps or ladders, for a one-line note on the page. */
  alpine: number;
  steps: number;
}

// How much a stretch of each class costs to walk: paths are best, car roads worst (as on the trip pages).
const FACTOR = [1, 1.15, 2.4, 2.2, 6, 10];
/** Gentler costs, tried as well: a short stretch of road or back the same way can beat a long detour (Peter, 22 Dec). */
const SOFT_FACTOR = [1, 1.1, 1.5, 2, 2.5, 3.5];
/** Ways of joining the points: [cost of a way already walked, softer road costs]. */
const STYLES: [number, boolean][] = [[8, false], [2, false], [1.3, true], [1, true]];
const FRESH_PENALTY = 8;
/** Chains and scrambling cost three times their length: walked to reach a picked place, never as a shortcut. */
const ALPINE_FACTOR = 3;
/** Most a marked trail on a residential or service road costs a metre (paths cost 1). */
const MARKED_ROAD_FACTOR = 1.3;
/** The cheapest a metre can cost (a marked path): the search's straight-line estimate. */
const MIN_COST_PER_M = 0.9;
const TRIES = 50;
/** Maps bigger than this many nodes (after splitting) get fewer bent tries, so a tap stays under ~1 s on a phone. */
const TRIES_NODES = 6000;
const MIN_TRIES = 15;
/** A pinhead is chosen over a loop that is at most this many minutes shorter. */
const PIN_SLACK_MIN = 10;
/** ...and only when the stretch walked both ways is at least this share of the walk. */
const PIN_STEM_SHARE = 0.2;

/** A binary min-heap of (cost, node) in typed arrays: the route maker runs hundreds of searches a pick (phone time). */
class Heap {
  k = new Float64Array(1024);
  v = new Int32Array(1024);
  size = 0;
  clear() { this.size = 0; }
  push(key: number, val: number) {
    if (this.size === this.k.length) {
      const k = new Float64Array(this.size * 2); k.set(this.k); this.k = k;
      const v = new Int32Array(this.size * 2); v.set(this.v); this.v = v;
    }
    const K = this.k, V = this.v;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (K[p] <= key) break;
      K[i] = K[p]; V[i] = V[p];
      i = p;
    }
    K[i] = key; V[i] = val;
  }
  /** Removes the smallest; its cost is left in `top`. */
  top = 0;
  pop(): number {
    const K = this.k, V = this.v;
    const val = V[0];
    this.top = K[0];
    const n = --this.size;
    if (n > 0) {
      const key = K[n], v = V[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && K[c + 1] < K[c]) c++;
        if (K[c] >= key) break;
        K[i] = K[c]; V[i] = V[c];
        i = c;
      }
      K[i] = key; V[i] = v;
    }
    return val;
  }
}

/** Costs from one node, read like a Map (only reached nodes are there). */
export class Costs {
  constructor(private dist: Float64Array) {}
  get(n: number): number | undefined { const d = this.dist[n]; return d === Infinity ? undefined : d; }
  has(n: number): boolean { return this.dist[n] !== Infinity; }
  get size(): number { let c = 0; for (const d of this.dist) if (d !== Infinity) c++; return c; }
}

/** Walking minutes: 4 km/h plus a minute per 10 m up, to 5 minutes (as the design). */
export function walkMinutes(len: number, up: number): number {
  return Math.round(((len / 1000) * 15 + up / 10) / 5) * 5;
}

export class PathPlanner {
  readonly d: PathData;
  private adj: [number, number][][];
  // The same map as flat arrays, for the searches: edges out of node u are off[u] … off[u + 1] - 1.
  private off: Int32Array;
  private to: Int32Array;
  private ek: Int32Array;
  private costHard: Float64Array;
  private costSoft: Float64Array;
  private costFlat: Float64Array;
  /** Straighten short detours in walk(); off while loop() and oneWay() search, on for the walk they return. */
  private polish = true;
  private dist: Float64Array;
  private prevN: Int32Array;
  private prevE: Int32Array;
  private used: Uint8Array;
  private heap = new Heap();
  /** Points [x, y, x, y …] along the edges of closures in force. */
  private shutPts: number[] = [];
  private inMain: Uint8Array;
  private costCache = new Map<number, Costs>();
  private loopCache = new Map<string, Walk | null>();
  private pool: number[] | null = null;
  park = 0;

  constructor(raw: PathData, opts: PlannerOptions = {}) {
    // Edges of closures in force are dropped before splitting, so no route can use them.
    const shut = new Set<number>();
    for (const id of opts.closedRules ?? []) for (const k of raw.closures?.[id] ?? []) shut.add(k);
    const d = densify(joinGaps(shut.size ? { ...raw, edges: raw.edges.filter((_, k) => !shut.has(k)) } : raw));
    for (const k of shut) {
      // a point every 20 m along the closed line, for closedAt()
      const e = raw.edges[k];
      const line = [raw.nodes[e[0]][0], raw.nodes[e[0]][1], ...e[4], raw.nodes[e[1]][0], raw.nodes[e[1]][1]];
      for (let q = 0; q + 3 < line.length; q += 2) {
        const [ax, ay, bx, by] = [line[q], line[q + 1], line[q + 2], line[q + 3]];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 20));
        for (let i = 0; i < n; i++) this.shutPts.push(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n);
      }
      this.shutPts.push(line[line.length - 2], line[line.length - 1]);
    }
    this.d = d;
    const n = d.nodes.length;
    this.adj = Array.from({ length: n }, () => []);
    const both: [number, number][][] = Array.from({ length: n }, () => []);
    d.edges.forEach((e, k) => {
      this.adj[e[0]].push([e[1], k]);
      if (!(flagsOf(e) & EDGE_ONEWAY)) this.adj[e[1]].push([e[0], k]);
      both[e[0]].push([e[1], k]);
      both[e[1]].push([e[0], k]);
    });
    this.off = new Int32Array(n + 1);
    for (let u = 0; u < n; u++) this.off[u + 1] = this.off[u] + this.adj[u].length;
    this.to = new Int32Array(this.off[n]);
    this.ek = new Int32Array(this.off[n]);
    for (let u = 0; u < n; u++) this.adj[u].forEach(([v, k], j) => { this.to[this.off[u] + j] = v; this.ek[this.off[u] + j] = k; });
    const m = d.edges.length;
    this.costHard = new Float64Array(m);
    this.costSoft = new Float64Array(m);
    this.costFlat = new Float64Array(m);
    for (let k = 0; k < m; k++) { this.costHard[k] = this.step(k); this.costSoft[k] = this.step(k, true); this.costFlat[k] = this.flatStep(k); }
    this.dist = new Float64Array(n);
    this.prevN = new Int32Array(n);
    this.prevE = new Int32Array(n);
    this.used = new Uint8Array(m);
    // Only the biggest connected piece of the map: a path cut off from the rest can't be reached.
    const comp = new Int32Array(n).fill(-1);
    const sizes: number[] = [];
    for (let s = 0; s < n; s++) {
      if (comp[s] >= 0 || !both[s].length) continue;
      const stack = [s];
      comp[s] = sizes.length;
      let size = 0;
      while (stack.length) {
        const u = stack.pop()!;
        size++;
        for (const [v] of both[u]) if (comp[v] < 0) { comp[v] = sizes.length; stack.push(v); }
      }
      sizes.push(size);
    }
    const big = sizes.indexOf(Math.max(...sizes));
    this.inMain = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.inMain[i] = comp[i] === big ? 1 : 0;
  }

  /** Metres east/south of the map's origin for a point on Earth. */
  toXY(lat: number, lon: number): [number, number] {
    const o = this.d.origin;
    return [(lon - o.lon) * 111195 * Math.cos((o.lat * Math.PI) / 180), -(lat - o.lat) * 111195];
  }

  toLonLat(x: number, y: number): [number, number] {
    const o = this.d.origin;
    return [o.lon + x / (111195 * Math.cos((o.lat * Math.PI) / 180)), o.lat - y / 111195];
  }

  nearest(x: number, y: number): number {
    let best = 0;
    let bd = Infinity;
    const N = this.d.nodes;
    for (let i = 0; i < N.length; i++) {
      if (!this.inMain[i]) continue;
      const dd = (N[i][0] - x) ** 2 + (N[i][1] - y) ** 2;
      if (dd < bd) { bd = dd; best = i; }
    }
    return best;
  }

  setPark(node: number) {
    if (node === this.park) return;
    this.park = node;
    this.loopCache.clear();
  }

  // Metres as walked: paths and forest or service roads alike, car roads still avoided. For straightening short detours.
  private flatStep(k: number): number {
    const e = this.d.edges[k];
    return e[2] * (e[3] >= 4 ? FACTOR[e[3]] : 1) * (flagsOf(e) & EDGE_ALPINE ? ALPINE_FACTOR : 1);
  }

  private step(k: number, soft = false): number {
    const e = this.d.edges[k];
    // A marked trail along a forest or service road is a hiking way: it costs little more than a path (Peter, 23 Dec
    // 2026: on Kamzík the route left the green-marked road for a V of paths beside it).
    const f = (soft ? SOFT_FACTOR : FACTOR)[e[3]];
    const cls = e[5] && e[3] >= 2 && e[3] <= 3 ? Math.min(f, MARKED_ROAD_FACTOR) : f;
    return e[2] * cls * (e[5] ? 0.9 : 1) * (flagsOf(e) & EDGE_ALPINE ? ALPINE_FACTOR : 1);
  }

  /** Walking cost from one node to every other (cached). */
  costsFrom(src: number): Costs {
    const hit = this.costCache.get(src);
    if (hit) return hit;
    const dist = new Float64Array(this.d.nodes.length).fill(Infinity);
    const { off, to, ek, costHard } = this;
    const h = this.heap;
    h.clear();
    dist[src] = 0;
    h.push(0, src);
    while (h.size) {
      const u = h.pop();
      const du = h.top;
      if (du > dist[u]) continue;
      for (let j = off[u]; j < off[u + 1]; j++) {
        const v = to[j];
        const nd = du + costHard[ek[j]];
        if (nd < dist[v]) { dist[v] = nd; h.push(nd, v); }
      }
    }
    const c = new Costs(dist);
    this.costCache.set(src, c);
    return c;
  }

  /** Shortest steps from s to t; ways already walked (this.used) cost more, so the walk comes back another way. */
  private route(s: number, t: number, avoid?: Set<number>, fresh = FRESH_PENALTY, soft: boolean | "flat" = false): [number, number, number][] | null {
    if (s === t) return [];
    const { off, to, ek, dist, prevN, prevE, used } = this;
    const cost = soft === "flat" ? this.costFlat : soft ? this.costSoft : this.costHard;
    dist.fill(Infinity);
    const h = this.heap;
    h.clear();
    // A*: no metre costs less than MIN_COST_PER_M, so the straight line to t times that never overestimates.
    const N = this.d.nodes;
    const tx = N[t][0], ty = N[t][1];
    const est = (v: number) => MIN_COST_PER_M * Math.hypot(N[v][0] - tx, N[v][1] - ty);
    dist[s] = 0;
    h.push(est(s), s);
    while (h.size) {
      const u = h.pop();
      if (u === t) break;
      const du = dist[u];
      if (h.top - est(u) > du + 1e-9) continue;
      for (let j = off[u]; j < off[u + 1]; j++) {
        const v = to[j];
        const k = ek[j];
        let c = cost[k];
        if (used[k]) c *= fresh;
        if (avoid && avoid.has(k)) c *= 2.5;
        const nd = du + c;
        if (nd < dist[v]) { dist[v] = nd; prevN[v] = u; prevE[v] = k; h.push(nd + est(v), v); }
      }
    }
    if (dist[t] === Infinity) return null;
    const steps: [number, number, number][] = [];
    for (let x = t; x !== s; ) {
      const u = prevN[x];
      steps.push([u, x, prevE[x]]);
      x = u;
    }
    return steps.reverse();
  }

  /**
   * Hooks out (Peter, 23 Dec 2026: "it really likes this detour"): where the walk turns sharply and comes back within a
   * few dozen metres of where it was a little earlier, the short way between those two places replaces the hook, as
   * long as it walks nothing the rest of the walk uses and skips none of the picked points.
   */
  private unhook(steps: [number, number, number][], keep: Set<number>): [number, number, number][] {
    const D = this.d;
    const N = D.nodes;
    for (let pass = 0; pass < 4; pass++) {
      const at = [steps.length ? steps[0][0] : -1, ...steps.map((st) => st[1])];
      const cum = [0];
      for (const st of steps) cum.push(cum[cum.length - 1] + D.edges[st[2]][2]);
      let done = false;
      // Two places on the walk 80-800 m apart along it, but close in a straight line (60 m, or under 0.3 of the way).
      const cands: [number, number][] = [];
      for (let i = 0; i < at.length; i++) {
        for (let j = i + 2; j < at.length && cum[j] - cum[i] <= 800; j++) {
          const along = cum[j] - cum[i];
          if (along < 80) continue;
          if (Math.hypot(N[at[i]][0] - N[at[j]][0], N[at[i]][1] - N[at[j]][1]) < Math.max(60, 0.3 * along)) cands.push([i, j]);
        }
      }
      // Widest first, so one shortcut takes the whole hook.
      cands.sort((a, b) => cum[b[1]] - cum[b[0]] - (cum[a[1]] - cum[a[0]]));
      for (const best of cands) {
        if (done) break;
        if (!best) continue;
        const [i, j] = best;
        let skips = false;
        for (let q = i + 1; q < j; q++) if (keep.has(at[q])) skips = true;
        if (skips) continue;
        const inside = new Set(steps.slice(i, j).map((st) => st[2]));
        this.used.fill(0);
        steps.forEach((st, q) => { if (q < i || q >= j) this.used[st[2]] = 1; });
        const short = this.route(at[i], at[j], undefined, 50);
        if (!short) continue;
        const shortLen = short.reduce((a, st) => a + D.edges[st[2]][2], 0);
        if (short.some((st) => this.used[st[2]] && !inside.has(st[2]))) continue;
        if (shortLen > 0.6 * (cum[j] - cum[i])) continue;
        steps = [...steps.slice(0, i), ...short, ...steps.slice(j)];
        done = true;
      }
      if (!done) break;
    }
    return steps;
  }

  /**
   * Short detours: where a stretch of 40-400 m has a way at least a quarter and 25 m shorter, counting forest and
   * service roads like paths, take it (Peter, 23 Dec 2026: the route went round the building at Hrubý Kolešavec
   * instead of along the short road in front of it).
   */
  private straighten(steps: [number, number, number][], keep: Set<number>): [number, number, number][] {
    const D = this.d;
    for (let pass = 0; pass < 6; pass++) {
      const at = [steps.length ? steps[0][0] : -1, ...steps.map((st) => st[1])];
      const cum = [0];
      for (const st of steps) cum.push(cum[cum.length - 1] + D.edges[st[2]][2]);
      let done = false;
      const N = D.nodes;
      // Only stretches whose ends are close in a straight line can hide a much shorter way; widest first.
      const cands: [number, number][] = [];
      for (let i = 0; i < at.length; i++) {
        for (let j = i + 2; j < at.length && cum[j] - cum[i] <= 400; j++) {
          const along = cum[j] - cum[i];
          if (along < 40) continue;
          if (Math.hypot(N[at[i]][0] - N[at[j]][0], N[at[i]][1] - N[at[j]][1]) < 0.6 * along) cands.push([i, j]);
        }
      }
      cands.sort((a, b) => cum[b[1]] - cum[b[0]] - (cum[a[1]] - cum[a[0]]));
      let tries = 0;
      for (const [i, j] of cands) {
        if (done || ++tries > 30) break;
        const along = cum[j] - cum[i];
        let skips = false;
        for (let q = i + 1; q < j; q++) if (keep.has(at[q])) skips = true;
        if (skips) continue;
        const inside = new Set(steps.slice(i, j).map((st) => st[2]));
        this.used.fill(0);
        steps.forEach((st, q) => { if (q < i || q >= j) this.used[st[2]] = 1; });
        const short = this.route(at[i], at[j], undefined, 1000, "flat");
        if (!short) continue;
        if (short.some((st) => this.used[st[2]] && !inside.has(st[2]))) continue;
        const len = short.reduce((a, st) => a + D.edges[st[2]][2], 0);
        if (len > 0.75 * along || along - len < 25) continue;
        steps = [...steps.slice(0, i), ...short, ...steps.slice(j)];
        done = true;
      }
      if (!done) break;
    }
    return steps;
  }

  /** Walk from the car park through the nodes in this order (closed: back to the car park). */
  walk(order: number[], closed: boolean, avoid?: Set<number>, fresh = FRESH_PENALTY, soft = false, keep?: Set<number>, hub = -1, back = false): Walk | null {
    const D = this.d;
    // A pinhead (closed walks only): car park to the hub, the circle from the hub, and the same way back.
    const stemmed = closed && hub >= 0 && hub !== this.park;
    const seq = stemmed ? [hub, ...order, hub] : [this.park, ...order, ...(closed && order.length ? [this.park] : [])];
    const used = new Set<number>();
    const uses = new Map<number, number>();
    this.used.fill(0);
    const line: [number, number][] = [];
    const marked: Walk["marked"] = [];
    const nodes = [this.park];
    const trail: Record<number, number> = {};
    const profile: [number, number][] = [[0, D.nodes[this.park][2]]];
    let len = 0;
    let up = 0;
    let alpine = 0;
    let stepsM = 0;
    let last = D.nodes[this.park][2];
    let runEnd = -1;
    let all: [number, number, number][] = [];
    let stem: [number, number, number][] = [];
    if (stemmed) {
      const s0 = this.route(this.park, hub, avoid, 1, soft);
      if (!s0) return null;
      stem = s0;
      for (const st of stem) this.used[st[2]] = 1;
    }
    for (let i = 0; i < seq.length - 1; i++) {
      const steps = this.route(seq[i], seq[i + 1], avoid, fresh, soft);
      if (!steps) return null;
      for (const st of steps) this.used[st[2]] = 1;
      all.push(...steps);
    }
    // Only the picked points must stay on the walk (bends added to shape a loop may go).
    all = this.unhook(all, keep ?? new Set(seq));
    if (this.polish) all = this.straighten(all, keep ?? new Set(seq));
    if (stemmed) all = [...stem, ...all, ...stem.slice().reverse().map(([a, b, k]) => [b, a, k] as [number, number, number])];
    // There and back (Peter, 26 Dec 2026, the default): the same paths home, walked the other way.
    else if (back && !closed) all = [...all, ...all.slice().reverse().map(([a, b, k]) => [b, a, k] as [number, number, number])];
    {
      const steps = all;
      for (const [from, to, k] of steps) {
        const e = D.edges[k];
        used.add(k);
        this.used[k] = 1;
        uses.set(k, (uses.get(k) ?? 0) + 1);
        nodes.push(to);
        const seg: [number, number][] = [[D.nodes[e[0]][0], D.nodes[e[0]][1]]];
        for (let q = 0; q < e[4].length; q += 2) seg.push([e[4][q], e[4][q + 1]]);
        seg.push([D.nodes[e[1]][0], D.nodes[e[1]][1]]);
        if (from !== e[0]) seg.reverse();
        if (e[5]) {
          // One run per unbroken stretch of the same colour.
          const prevRun = marked[marked.length - 1];
          if (prevRun && prevRun.colour === e[5] && runEnd === line.length - 1) prevRun.line.push(...seg.slice(1));
          else marked.push({ colour: e[5], line: seg.slice() });
          trail[e[5]] = (trail[e[5]] ?? 0) + e[2];
        }
        line.push(...(line.length ? seg.slice(1) : seg));
        if (e[5]) runEnd = line.length - 1;
        len += e[2];
        if (flagsOf(e) & EDGE_ALPINE) alpine += e[2];
        if (flagsOf(e) & EDGE_STEPS) stepsM += e[2];
        const z = D.nodes[to][2];
        if (z > last) up += z - last;
        last = z;
        profile.push([len, z]);
      }
    }
    const w: Walk = {
      line,
      marked,
      len,
      up: Math.round(up / 10) * 10,
      min: walkMinutes(len, up),
      profile,
      trail,
      nodes,
      edges: used,
      uses,
      round: 0,
      again: 0,
      stem: 0,
      circle: [0, Math.max(0, line.length - 1)],
      cross: 0,
      alpine: Math.round(alpine),
      steps: Math.round(stepsM),
    };
    this.judge(w);
    return w;
  }

  /** Round (area against a circle of the same length: a figure 8's lobes cancel out), not walked twice, not beside itself. */
  private judge(w: Walk) {
    const all = w.line;
    // Pinhead (Peter, 24 Dec 2026): a loop may go out from the car and back on the same path, then circle in the good
    // area. The stem is the start walked again, in reverse, at the end; roundness is judged on the circle alone.
    let stem = 0;
    let a = 0;
    let b = all.length - 1;
    const isLoop = all.length > 2 && Math.hypot(all[0][0] - all[b][0], all[0][1] - all[b][1]) < 30;
    if (isLoop) {
      while (a + 1 < b - 1 && Math.hypot(all[a + 1][0] - all[b - 1][0], all[a + 1][1] - all[b - 1][1]) < 15) {
        stem += Math.hypot(all[a + 1][0] - all[a][0], all[a + 1][1] - all[a][1]);
        a++;
        b--;
      }
    }
    const L = stem > 0 ? all.slice(a, b + 1) : all;
    let A = 0;
    let P = 0;
    for (let i = 0; i < L.length - 1; i++) {
      A += L[i][0] * L[i + 1][1] - L[i + 1][0] * L[i][1];
      P += Math.hypot(L[i + 1][0] - L[i][0], L[i + 1][1] - L[i][1]);
    }
    w.round = P > 0 ? Math.min(1, (4 * Math.PI * Math.abs(A / 2)) / (P * P)) : 0;
    let again = 0;
    w.uses.forEach((n, k) => { if (n > 1) again += this.d.edges[k][2] * (n - 1); });
    // Beside itself: points within 35 m of a part of the walk at least 300 m further along.
    const S = 40;
    const grid = new Map<number, number[]>();
    const cum = [0];
    for (let j = 1; j < L.length; j++) cum.push(cum[j - 1] + Math.hypot(L[j][0] - L[j - 1][0], L[j][1] - L[j - 1][1]));
    L.forEach((p, m) => {
      const key = cellKey(Math.floor(p[0] / S), Math.floor(p[1] / S));
      const list = grid.get(key);
      if (list) list.push(m);
      else grid.set(key, [m]);
    });
    let near = 0;
    for (let n = 1; n < L.length; n++) {
      const gx = Math.floor(L[n][0] / S);
      const gy = Math.floor(L[n][1] / S);
      let hit = false;
      for (let dx = -1; dx <= 1 && !hit; dx++) {
        for (let dy = -1; dy <= 1 && !hit; dy++) {
          for (const o of grid.get(cellKey(gx + dx, gy + dy)) ?? []) {
            if (Math.abs(cum[o] - cum[n]) >= 300 && Math.hypot(L[o][0] - L[n][0], L[o][1] - L[n][1]) < 35) { hit = true; break; }
          }
        }
      }
      if (hit) near += cum[n] - cum[n - 1];
    }
    // The stem is walked twice on purpose: it is not "again" (it still costs its walking time).
    w.stem = stem;
    w.circle = [a, b];
    // Beside itself on another path counts more than the same path twice (Peter, 26 Dec 2026: two paths close together
    // made it go out on one and back on the other "for no reason"). A retrace shows in `near` twice (both ways), so only
    // what is left after that is a parallel path.
    w.again = Math.max(0, again + 0.75 * Math.max(0, near - 2 * again) - stem);
    const cumAll = [0];
    for (let j = 1; j < all.length; j++) cumAll.push(cumAll[j - 1] + Math.hypot(all[j][0] - all[j - 1][0], all[j][1] - all[j - 1][1]));
    w.cross = this.crossings(w, cumAll);
  }

  /** Where the line crosses itself (segments at least 150 m apart along the walk), plus junctions passed twice on four different ways. */
  private crossings(w: Walk, cum: number[]): number {
    const L = w.line;
    const S = 60;
    const cells = new Map<number, number[]>();
    for (let i = 0; i < L.length - 1; i++) {
      const x0 = Math.floor(Math.min(L[i][0], L[i + 1][0]) / S), x1 = Math.floor(Math.max(L[i][0], L[i + 1][0]) / S);
      const y0 = Math.floor(Math.min(L[i][1], L[i + 1][1]) / S), y1 = Math.floor(Math.max(L[i][1], L[i + 1][1]) / S);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const key = cellKey(gx, gy);
        const list = cells.get(key);
        if (list) list.push(i);
        else cells.set(key, [i]);
      }
    }
    const hits: number[] = [];
    const seen = new Set<number>();
    const nL = L.length;
    cells.forEach((list) => {
      for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
        const i = Math.min(list[a], list[b]), j = Math.max(list[a], list[b]);
        if (cum[j] - cum[i + 1] < 150 || seen.has(i * nL + j)) continue;
        seen.add(i * nL + j);
        if (segmentsCross(L[i], L[i + 1], L[j], L[j + 1])) hits.push(cum[i]);
      }
    });
    // Junctions: the walk is a list of nodes; a node met twice where the four ways in and out all differ.
    const N = w.nodes;
    const at = new Map<number, number[]>();
    for (let i = 1; i < N.length - 1; i++) {
      const list = at.get(N[i]);
      if (list) list.push(i);
      else at.set(N[i], [i]);
    }
    let junctions = 0;
    at.forEach((list) => {
      for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
        const p = list[a], q = list[b];
        const ways = new Set([N[p - 1], N[p + 1], N[q - 1], N[q + 1]]);
        if (ways.size === 4) junctions++;
      }
    });
    // Neighbouring hits are one crossing drawn on several short segments.
    hits.sort((a, b) => a - b);
    let lines = 0;
    for (let k = 0; k < hits.length; k++) if (!k || hits[k] - hits[k - 1] > 60) lines++;
    return lines + junctions;
  }

  /**
   * Higher is better, in minutes. Peter (22 Dec, on the preview): the route must stay close to the points picked and
   * never wander off "for no reason", and never make a figure 8. So walking time counts most; a stretch walked twice
   * or beside itself costs its walk once more, every crossing 30 minutes; roundness only breaks ties.
   */
  private score(w: Walk, target: number | null): number {
    const minutes = target ? Math.abs(w.min - target) : w.min;
    // Back the same way for a short bit is fine; a walk that is mostly there and back again is not a loop.
    const share = w.len ? w.again / w.len : 0;
    // A stem over twice the circle (or a circle under 400 m) is mostly there and back: walked twice after all.
    const circle = w.len - 2 * w.stem;
    // And only a real circle earns it: spurs off a stem (a tree, round near 0) are just there and back again.
    const stemCost = w.stem > 2 * circle || circle < 400 || w.round < 0.2 ? (w.stem / 1000) * 15 * 2 : (w.stem / 1000) * 3;
    return -minutes - (w.again / 1000) * 15 * (1 + 2 * share) - stemCost - w.cross * 30 + 3 * w.round;
  }

  /** The shortest order to visit the nodes from the car park (closed: back to it). Indexes into `nodes`. */
  bestOrder(nodes: number[], closed: boolean): number[] {
    const n = nodes.length;
    if (n < 2) return nodes.map((_, k) => k);
    const all = [this.park, ...nodes];
    const C = all.map((a) => { const m = this.costsFrom(a); return all.map((b) => m.get(b) ?? 1e9); });
    const cost = (o: number[]) => {
      let t = C[0][o[0] + 1];
      for (let i = 1; i < o.length; i++) t += C[o[i - 1] + 1][o[i] + 1];
      return t + (closed ? C[o[o.length - 1] + 1][0] : 0);
    };
    if (n <= 7) {
      let best: number[] = [];
      let bc = Infinity;
      const used = new Array(n).fill(false);
      const cur: number[] = [];
      const go = (acc: number) => {
        if (acc >= bc) return;
        if (cur.length === n) {
          const t = acc + (closed ? C[cur[n - 1] + 1][0] : 0);
          if (t < bc) { bc = t; best = cur.slice(); }
          return;
        }
        const at = cur.length ? cur[cur.length - 1] + 1 : 0;
        for (let j = 0; j < n; j++) {
          if (used[j]) continue;
          used[j] = true;
          cur.push(j);
          go(acc + C[at][j + 1]);
          cur.pop();
          used[j] = false;
        }
      };
      go(0);
      return best;
    }
    // Many points: nearest first, then untangle.
    const left = nodes.map((_, k) => k);
    let o: number[] = [];
    let at = 0;
    while (left.length) {
      left.sort((a, b) => C[at][a + 1] - C[at][b + 1]);
      const nx = left.shift()!;
      o.push(nx);
      at = nx + 1;
    }
    for (let again = true; again; ) {
      again = false;
      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const t = [...o.slice(0, i), ...o.slice(i, j + 1).reverse(), ...o.slice(j + 1)];
          if (cost(t) < cost(o) - 1) { o = t; again = true; }
        }
      }
    }
    return o;
  }

  /** Junctions spread over the map (one per 350 m square), to bend a loop through when the points alone make a bad shape. */
  private bendPool(): number[] {
    if (this.pool) return this.pool;
    const N = this.d.nodes;
    const seen = new Set<string>();
    const out: number[] = [];
    for (let i = 0; i < N.length; i++) {
      if (!this.inMain[i] || this.adj[i].length < 3) continue;
      if (!this.adj[i].every(([, k]) => this.d.edges[k][3] <= 2)) continue;
      const key = `${Math.floor(N[i][0] / 350)},${Math.floor(N[i][1] / 350)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(i);
    }
    return (this.pool = out);
  }

  /**
   * The best loop from the car park through these nodes. Sorted first, so the same set in any order gives the same
   * loop; tries the points alone and ~50 variants bent through extra junctions (a fixed random sequence).
   */
  loop(nodeList: number[], target: number | null = null, prev?: Set<number>): Walk | null {
    const must = [...new Set(nodeList)].sort((a, b) => a - b);
    if (!must.length) return null;
    const key = `${this.park}|${must.join(",")}|${target}`;
    if (this.loopCache.has(key)) return this.loopCache.get(key)!;
    const N = this.d.nodes;
    const P = N[this.park];
    let cx = P[0];
    let cy = P[1];
    for (const n of must) { cx += N[n][0]; cy += N[n][1]; }
    cx /= must.length + 1;
    cy /= must.length + 1;
    const reach = target ? (target / 60) * 1100 : 1500;
    const pool = this.bendPool().filter((n) => Math.hypot(N[n][0] - cx, N[n][1] - cy) < reach);
    let rnd = 1;
    const rand = () => ((rnd = (rnd * 16807) % 2147483647), rnd / 2147483647);
    let best: Walk | null = null;
    let bs = -Infinity;
    const tried = new Set<string>();
    const keepSet = new Set([this.park, ...must]);
    let how: [number[], number, boolean, number] | null = null;
    // The best pinhead too: one way is easier to read than a loop that is only a little shorter (Peter, 24 Dec 2026:
    // two nearly equal castle routes, one back the same way and one round by the river, made no sense side by side).
    let pin: Walk | null = null;
    let ps = -Infinity;
    let pinHow: [number[], number, boolean, number] | null = null;
    this.polish = false;
    // Stay close to the route on screen (Peter, 24 Dec 2026: one more point changed parts of the route far away):
    // a walk earns back the share of the previous route it keeps.
    let prevLen = 0;
    prev?.forEach((k) => { prevLen += this.d.edges[k][2]; });
    const keeps = (w: Walk) => {
      if (!prev || !prevLen) return 0;
      let kept = 0;
      w.edges.forEach((k) => { if (prev.has(k)) kept += this.d.edges[k][2]; });
      return 25 * (kept / prevLen);
    };
    const tryOne = (bends: number[], byAngle: boolean, hub = -1) => {
      const nodes = [...must, ...bends];
      const home = this.park;
      if (hub >= 0) this.park = hub;
      const idx = byAngle
        ? nodes.map((_, k) => k).sort((a, b) => Math.atan2(N[nodes[a]][1] - P[1], N[nodes[a]][0] - P[0]) - Math.atan2(N[nodes[b]][1] - P[1], N[nodes[b]][0] - P[0]))
        : this.bestOrder(nodes, true);
      this.park = home;
      const order = idx.map((k) => nodes[k]);
      const k = `${hub}:${order.join(",")}`;
      if (tried.has(k)) return;
      tried.add(k);
      // No walk is shorter than the straight lines between its points, and the score is at best minus its minutes
      // plus 3 for roundness: an order that can't beat the best so far is not walked (same result, far fewer searches).
      if (!target && best && hub < 0 && !prev) {
        let crow = 0;
        let at = P;
        for (const n of [...order, this.park]) { crow += Math.hypot(N[n][0] - at[0], N[n][1] - at[1]); at = N[n]; }
        if (-((crow / 1000) * 15) + 3 + 2.5 < bs) return;
      }
      // The points alone are joined every way; bent variants only the usual way (time on a phone).
      for (const [fresh, soft] of bends.length || hub >= 0 ? STYLES.slice(0, 1) : STYLES) {
        const w = this.walk(order, true, undefined, fresh, soft, hub >= 0 ? new Set([...keepSet, hub]) : keepSet, hub);
        if (!w) continue;
        const sc = this.score(w, target) + keeps(w);
        if (sc > bs) { bs = sc; best = w; how = [order, fresh, soft, hub]; }
        if (this.isPinhead(w) && sc > ps) { ps = sc; pin = w; pinHow = [order, fresh, soft, hub]; }
      }
    };
    tryOne([], false);
    tryOne([], true);
    const tries = Math.max(MIN_TRIES, Math.min(TRIES, Math.round((TRIES * TRIES_NODES) / N.length)));
    for (let t = 0; t < tries; t++) {
      const nb = 1 + Math.floor(rand() * 3);
      const b: number[] = [];
      for (let j = 0; j < nb && pool.length; j++) b.push(pool[Math.floor(rand() * pool.length)]);
      tryOne(b, rand() < 0.5);
    }
    // Pinheads (Peter, 24 Dec 2026): out on the shortest way towards the points, a circle there, back the same way.
    // Hubs are junctions along that way; the circle round them comes from the cost of walking a path twice.
    for (const hub of this.hubs(must)) {
      tryOne([], false, hub);
      const near = pool.filter((n) => Math.hypot(N[n][0] - N[hub][0], N[n][1] - N[hub][1]) < 700);
      for (let t = 0; t < 4 && near.length; t++) tryOne([near[Math.floor(rand() * near.length)]], rand() < 0.5, hub);
    }
    // Only a real pinhead, whose shared stretch is a fair part of the walk: one that only shares a few hundred metres
    // is just a longer loop (Peter, 24 Dec 2026: from the car park by the river, the plain loop made more sense).
    if (pin && pinHow && best && (pin as Walk).stem >= PIN_STEM_SHARE * (pin as Walk).len
      && (pin as Walk).min <= (best as Walk).min + PIN_SLACK_MIN && (pin as Walk).cross <= (best as Walk).cross) {
      best = pin;
      how = pinHow;
    }
    this.polish = true;
    if (how && best) {
      // The straightened walk only if it adds no crossing.
      const w = this.walk(how[0], true, undefined, how[1], how[2], how[3] >= 0 ? new Set([...keepSet, how[3]]) : keepSet, how[3]);
      if (w && w.cross <= (best as Walk).cross) best = w;
    }
    this.loopCache.set(key, best);
    return best;
  }

  /** A loop with a real stem out from the car and a clean circle at the far end. */
  private isPinhead(w: Walk): boolean {
    const circle = w.len - 2 * w.stem;
    return w.stem >= 200 && circle >= 400 && w.stem <= 2 * circle && w.round >= 0.2 && w.again < 0.1 * w.len;
  }

  /** Junctions along the shortest way from the car park towards the points (30-90 % of it), a pinhead's possible hubs. */
  private hubs(must: number[]): number[] {
    const N = this.d.nodes;
    const P = N[this.park];
    const near = must.reduce((b, n) => (Math.hypot(N[n][0] - P[0], N[n][1] - P[1]) < Math.hypot(N[b][0] - P[0], N[b][1] - P[1]) ? n : b), must[0]);
    const way = this.route(this.park, near, undefined, 1, false);
    if (!way || way.length < 3) return [];
    const total = way.reduce((a, st) => a + this.d.edges[st[2]][2], 0);
    if (total < 300) return [];
    const out: number[] = [];
    let at = 0;
    let want = [0.3, 0.5, 0.7, 0.9];
    for (const [, to, k] of way) {
      at += this.d.edges[k][2];
      if (want.length && at >= want[0] * total && this.adj[to].length >= 3) {
        out.push(to);
        want = want.filter((f) => f * total > at);
      }
    }
    return out;
  }

  /** Not back to the car: the shortest way through the set, ending at the last point (order of the set ignored). */
  oneWay(nodeList: number[], back = false): Walk | null {
    const sorted = [...new Set(nodeList)].sort((a, b) => a - b);
    if (!sorted.length) return null;
    const key = `${this.park}|${sorted.join(",")}|${back ? "back" : "one"}`;
    if (this.loopCache.has(key)) return this.loopCache.get(key)!;
    // Judged like a loop (Peter, 23 Dec 2026: with "Okruh späť k autu" off he got figure 8s): the cheapest few orders,
    // each joined every way, and the best shape wins, not just the shortest legs.
    const all = [this.park, ...sorted];
    const C = all.map((x) => { const m = this.costsFrom(x); return all.map((y) => m.get(y) ?? 1e9); });
    const cost = (o: number[]) => o.reduce((t, k, i) => t + C[i ? o[i - 1] + 1 : 0][k + 1], 0);
    const orders: number[][] = [];
    const idx = sorted.map((_, k) => k);
    if (idx.length <= 6) {
      const perm = (rest: number[], acc: number[]) => {
        if (!rest.length) orders.push(acc);
        for (let i = 0; i < rest.length; i++) perm([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, rest[i]]);
      };
      perm(idx, []);
    } else orders.push(this.bestOrder(sorted, false));
    orders.sort((x, y) => cost(x) - cost(y));
    const keep = new Set([this.park, ...sorted]);
    let best: Walk | null = null;
    let bs = -Infinity;
    let how: [number[], number, boolean] | null = null;
    this.polish = false;
    for (const o of orders.slice(0, 8)) {
      for (const [fresh, soft] of STYLES) {
        const order = o.map((k) => sorted[k]);
        const w = this.walk(order, false, undefined, fresh, soft, keep);
        if (!w) continue;
        const sc = this.score(w, null);
        if (sc > bs) { bs = sc; best = w; how = [order, fresh, soft]; }
      }
    }
    this.polish = true;
    if (how && best) {
      // The straightened walk only if it adds no crossing.
      const w = this.walk(how[0], false, undefined, how[1], how[2], keep);
      if (w && w.cross <= (best as Walk).cross) best = w;
      // There and back: the way out found as above, then home on the same paths.
      if (back) best = this.walk(how[0], false, undefined, how[1], how[2], keep, -1, true) ?? best;
    }
    this.loopCache.set(key, best);
    return best;
  }

  /**
   * Whether the path nearest to (x, y) can't be walked now: a closure in force covers it (TANAP from 1 November),
   * or it is cut off. nearest() would quietly move such a pick to the closest open path, often hundreds of metres
   * away (winter test, 23 Dec 2026: 45% of named picks in the 153 places with closures), so the page greys the
   * place out and says why instead.
   */
  closedAt(x: number, y: number, maxM = 150): boolean {
    const N = this.d.nodes;
    let best = -1;
    let bd = maxM * maxM;
    for (let i = 0; i < N.length; i++) {
      if (!this.inMain[i] && !this.adj[i].length) continue;
      const dd = (N[i][0] - x) ** 2 + (N[i][1] - y) ** 2;
      if (dd < bd) { bd = dd; best = i; }
    }
    const S = this.shutPts;
    for (let q = 0; q < S.length; q += 2) {
      if ((S[q] - x) ** 2 + (S[q + 1] - y) ** 2 < bd) return true;
    }
    return best >= 0 && !this.inMain[best];
  }

  /** Whether a node is on the reachable part of the map. */
  reachable(node: number): boolean {
    return this.inMain[node] === 1;
  }
}

/** A grid cell as one number (cells stay within ±2^20 of the origin). */
const cellKey = (gx: number, gy: number) => (gx + 1048576) * 2097152 + (gy + 1048576);

function segmentsCross(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const o = (p: [number, number], q: [number, number], r: [number, number]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * Splits long ways into pieces of about 50 m, so a tap on a path lands on that path (Peter, 22 Dec: points snapped to
 * another path), and so a point can sit part way along a way. Heights in between are interpolated.
 */
/**
 * Ways in the map data often stop a few metres short of the way they meet, without a shared point, so a route could
 * not step across (Peter, 23 Dec 2026: at Hrubý Kolešavec it went round the building because the path in front ended
 * 4 m from the next one). A loose end within GAP_M of another way is joined to it, splitting that way if needed.
 */
const GAP_M = 6;
export function joinGaps(d: PathData): PathData {
  const nodes = d.nodes.slice();
  const edges = d.edges.slice();
  const deg = new Uint16Array(nodes.length);
  for (const e of edges) { deg[e[0]]++; deg[e[1]]++; }
  const lineOf = (e: PathData["edges"][number]) => {
    const pts: number[] = [nodes[e[0]][0], nodes[e[0]][1], ...e[4], nodes[e[1]][0], nodes[e[1]][1]];
    return pts;
  };
  // Segments in a 20 m grid.
  const G = 20;
  const grid = new Map<string, number[]>();
  const add = (k: number) => {
    const L = lineOf(edges[k]);
    for (let q = 0; q + 3 < L.length; q += 2) {
      const x0 = Math.floor(Math.min(L[q], L[q + 2]) / G), x1 = Math.floor(Math.max(L[q], L[q + 2]) / G);
      const y0 = Math.floor(Math.min(L[q + 1], L[q + 3]) / G), y1 = Math.floor(Math.max(L[q + 1], L[q + 3]) / G);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const key = x + "," + y;
        const cell = grid.get(key);
        if (cell) { if (cell[cell.length - 1] !== k) cell.push(k); } else grid.set(key, [k]);
      }
    }
  };
  for (let k = 0; k < edges.length; k++) add(k);
  const ends: number[] = [];
  for (let i = 0; i < nodes.length; i++) if (deg[i] === 1) ends.push(i);
  for (const i of ends) {
    if (deg[i] !== 1) continue;
    const [px, py] = nodes[i];
    let best = GAP_M, bk = -1, bq = 0, bt = 0;
    const seen = new Set<number>();
    for (let x = Math.floor((px - GAP_M) / G); x <= Math.floor((px + GAP_M) / G); x++) {
      for (let y = Math.floor((py - GAP_M) / G); y <= Math.floor((py + GAP_M) / G); y++) {
        for (const k of grid.get(x + "," + y) ?? []) {
          if (seen.has(k)) continue;
          seen.add(k);
          const e = edges[k];
          if (e[0] === i || e[1] === i) continue;
          const L = lineOf(e);
          for (let q = 0; q + 3 < L.length; q += 2) {
            const dx = L[q + 2] - L[q], dy = L[q + 3] - L[q + 1];
            const l2 = dx * dx + dy * dy;
            const t = l2 ? Math.max(0, Math.min(1, ((px - L[q]) * dx + (py - L[q + 1]) * dy) / l2)) : 0;
            const dd = Math.hypot(L[q] + t * dx - px, L[q + 1] + t * dy - py);
            if (dd < best) { best = dd; bk = k; bq = q; bt = t; }
          }
        }
      }
    }
    if (bk < 0) continue;
    const e = edges[bk];
    const L = lineOf(e);
    const fl = flagsOf(e);
    const cx = L[bq] + bt * (L[bq + 2] - L[bq]), cy = L[bq + 1] + bt * (L[bq + 3] - L[bq + 1]);
    let to: number;
    const nearA = Math.hypot(nodes[e[0]][0] - cx, nodes[e[0]][1] - cy), nearB = Math.hypot(nodes[e[1]][0] - cx, nodes[e[1]][1] - cy);
    if (nearA < 2) to = e[0];
    else if (nearB < 2) to = e[1];
    else {
      // Split the way at the closest point; its length shared out by distance along its line.
      let along = 0, total = 0;
      for (let q = 0; q + 3 < L.length; q += 2) {
        const seg = Math.hypot(L[q + 2] - L[q], L[q + 3] - L[q + 1]);
        if (q < bq) along += seg;
        else if (q === bq) along += seg * bt;
        total += seg;
      }
      const f = total > 0 ? along / total : 0.5;
      to = nodes.length;
      nodes.push([cx, cy, nodes[e[0]][2] + (nodes[e[1]][2] - nodes[e[0]][2]) * f]);
      const inner = e[4];
      const midA = inner.slice(0, bq), midB = inner.slice(bq);
      const a: PathData["edges"][number] = fl ? [e[0], to, e[2] * f, e[3], midA, e[5], fl] : [e[0], to, e[2] * f, e[3], midA, e[5]];
      const b: PathData["edges"][number] = fl ? [to, e[1], e[2] * (1 - f), e[3], midB, e[5], fl] : [to, e[1], e[2] * (1 - f), e[3], midB, e[5]];
      edges[bk] = a;
      edges.push(b);
      add(bk);
      add(edges.length - 1);
    }
    const mine = edges.find((x) => x[0] === i || x[1] === i)!;
    edges.push([i, to, Math.max(best, 1), mine[3], [], 0]);
    deg[i]++;
  }
  return { ...d, nodes, edges };
}

export function densify(d: PathData, piece = 50): PathData {
  const nodes = d.nodes.slice();
  const edges: PathData["edges"] = [];
  for (const e of d.edges) {
    const [a, b, len, cls, mid, trail] = e;
    const fl = flagsOf(e);
    const pts: [number, number][] = [[nodes[a][0], nodes[a][1]]];
    for (let q = 0; q < mid.length; q += 2) pts.push([mid[q], mid[q + 1]]);
    pts.push([nodes[b][0], nodes[b][1]]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const geo = cum[cum.length - 1];
    const parts = Math.round(len / piece);
    if (parts < 2 || geo <= 0) {
      edges.push(e);
      continue;
    }
    const za = nodes[a][2], zb = nodes[b][2];
    let from = a;
    let i = 1;
    let inner: number[] = [];
    for (let p = 1; p <= parts; p++) {
      const target = (geo * p) / parts;
      while (i < pts.length - 1 && cum[i] < target - 0.01) {
        inner.push(pts[i][0], pts[i][1]);
        i++;
      }
      let to: number;
      if (p === parts) to = b;
      else {
        // A new point on the way, between pts[i-1] and pts[i].
        const t = (target - cum[i - 1]) / Math.max(cum[i] - cum[i - 1], 1e-6);
        const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
        const y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
        to = nodes.length;
        nodes.push([x, y, za + ((zb - za) * p) / parts]);
      }
      edges.push(fl ? [from, to, len / parts, cls, inner, trail, fl] : [from, to, len / parts, cls, inner, trail]);
      from = to;
      inner = [];
    }
  }
  return { ...d, nodes, edges };
}

/** Which path file serves a place: the weekly build writes one per main place (public/data/paths/<slug>.json,
 * pipeline/pathmaps.py). A place with no paths has no file; the page then says the map could not load. */
export function pathFileFor(placeSlug: string): string | null {
  return placeSlug || null;
}
