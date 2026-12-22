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
  /** [from, to, length m, class 0-5 (path … road), inner points [x, y, x, y …], trail colour 0 none 1 red 2 blue 3 green 4 yellow] */
  edges: [number, number, number, number, number[], number][];
  /** Places: kind, name, x, y, popularity, 1 = well known (always shown) */
  pts: { k: string; n: string; x: number; y: number; p: number; m: number }[];
  /** Public car parks round the place (name, spaces when known), for the first step. */
  parks?: { n: string | null; x: number; y: number; cap: number | null; fee: string | null }[];
  /** Bus and tram stops round the place. */
  stops?: { n: string; x: number; y: number; tram: boolean }[];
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
  /** Times the walk crosses or touches itself (a figure 8's waist). */
  cross: number;
}

// How much a stretch of each class costs to walk: paths are best, car roads worst (as on the trip pages).
const FACTOR = [1, 1.15, 2.4, 4, 6, 10];
/** Gentler costs, tried as well: a short stretch of road or back the same way can beat a long detour (Peter, 22 Dec). */
const SOFT_FACTOR = [1, 1.1, 1.5, 2, 2.5, 3.5];
/** Ways of joining the points: [cost of a way already walked, softer road costs]. */
const STYLES: [number, boolean][] = [[8, false], [2, false], [1.3, true], [1, true]];
const FRESH_PENALTY = 8;
const TRIES = 50;

class Heap {
  a: [number, number][] = [];
  push(k: number, v: number) {
    const a = this.a;
    a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Walking minutes: 4 km/h plus a minute per 10 m up, to 5 minutes (as the design). */
export function walkMinutes(len: number, up: number): number {
  return Math.round(((len / 1000) * 15 + up / 10) / 5) * 5;
}

export class PathPlanner {
  readonly d: PathData;
  private adj: [number, number][][];
  private inMain: Uint8Array;
  private costCache = new Map<number, Map<number, number>>();
  private loopCache = new Map<string, Walk | null>();
  private pool: number[] | null = null;
  park = 0;

  constructor(raw: PathData) {
    const d = densify(raw);
    this.d = d;
    const n = d.nodes.length;
    this.adj = Array.from({ length: n }, () => []);
    d.edges.forEach((e, k) => {
      this.adj[e[0]].push([e[1], k]);
      this.adj[e[1]].push([e[0], k]);
    });
    // Only the biggest connected piece of the map: a path cut off from the rest can't be reached.
    const comp = new Int32Array(n).fill(-1);
    const sizes: number[] = [];
    for (let s = 0; s < n; s++) {
      if (comp[s] >= 0 || !this.adj[s].length) continue;
      const stack = [s];
      comp[s] = sizes.length;
      let size = 0;
      while (stack.length) {
        const u = stack.pop()!;
        size++;
        for (const [v] of this.adj[u]) if (comp[v] < 0) { comp[v] = sizes.length; stack.push(v); }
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

  private step(k: number, soft = false): number {
    const e = this.d.edges[k];
    return e[2] * (soft ? SOFT_FACTOR : FACTOR)[e[3]] * (e[5] ? 0.9 : 1);
  }

  /** Walking cost from one node to every other (cached). */
  costsFrom(src: number): Map<number, number> {
    const hit = this.costCache.get(src);
    if (hit) return hit;
    const dist = new Map<number, number>([[src, 0]]);
    const h = new Heap();
    h.push(0, src);
    while (h.a.length) {
      const [d, u] = h.pop();
      if (d > dist.get(u)!) continue;
      for (const [v, k] of this.adj[u]) {
        const nd = d + this.step(k);
        if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); h.push(nd, v); }
      }
    }
    this.costCache.set(src, dist);
    return dist;
  }

  /** Shortest steps from s to t; ways already walked (used) cost more, so the walk comes back another way. */
  private route(s: number, t: number, used: Set<number>, avoid?: Set<number>, fresh = FRESH_PENALTY, soft = false): [number, number, number][] | null {
    if (s === t) return [];
    const dist = new Map<number, number>([[s, 0]]);
    const prev = new Map<number, [number, number]>();
    const h = new Heap();
    h.push(0, s);
    while (h.a.length) {
      const [d, u] = h.pop();
      if (u === t) break;
      if (d > dist.get(u)!) continue;
      for (const [v, k] of this.adj[u]) {
        const nd = d + this.step(k, soft) * (used.has(k) ? fresh : 1) * (avoid?.has(k) ? 2.5 : 1);
        if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, [u, k]); h.push(nd, v); }
      }
    }
    if (!prev.has(t)) return null;
    const steps: [number, number, number][] = [];
    for (let x = t; x !== s; ) {
      const [u, k] = prev.get(x)!;
      steps.push([u, x, k]);
      x = u;
    }
    return steps.reverse();
  }

  /** Walk from the car park through the nodes in this order (closed: back to the car park). */
  walk(order: number[], closed: boolean, avoid?: Set<number>, fresh = FRESH_PENALTY, soft = false): Walk | null {
    const D = this.d;
    const seq = [this.park, ...order, ...(closed && order.length ? [this.park] : [])];
    const used = new Set<number>();
    const uses = new Map<number, number>();
    const line: [number, number][] = [];
    const marked: Walk["marked"] = [];
    const nodes = [seq[0]];
    const trail: Record<number, number> = {};
    const profile: [number, number][] = [[0, D.nodes[seq[0]][2]]];
    let len = 0;
    let up = 0;
    let last = D.nodes[seq[0]][2];
    let runEnd = -1;
    for (let i = 0; i < seq.length - 1; i++) {
      const steps = this.route(seq[i], seq[i + 1], used, avoid, fresh, soft);
      if (!steps) return null;
      for (const [from, to, k] of steps) {
        const e = D.edges[k];
        used.add(k);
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
      cross: 0,
    };
    this.judge(w);
    return w;
  }

  /** Round (area against a circle of the same length: a figure 8's lobes cancel out), not walked twice, not beside itself. */
  private judge(w: Walk) {
    const L = w.line;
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
    const grid = new Map<string, number[]>();
    const cum = [0];
    for (let j = 1; j < L.length; j++) cum.push(cum[j - 1] + Math.hypot(L[j][0] - L[j - 1][0], L[j][1] - L[j - 1][1]));
    L.forEach((p, m) => {
      const key = `${Math.floor(p[0] / S)},${Math.floor(p[1] / S)}`;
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
          for (const o of grid.get(`${gx + dx},${gy + dy}`) ?? []) {
            if (Math.abs(cum[o] - cum[n]) >= 300 && Math.hypot(L[o][0] - L[n][0], L[o][1] - L[n][1]) < 35) { hit = true; break; }
          }
        }
      }
      if (hit) near += cum[n] - cum[n - 1];
    }
    w.again = Math.max(again, near / 2);
    w.cross = this.crossings(w, cum);
  }

  /** Where the line crosses itself (segments at least 150 m apart along the walk), plus junctions passed twice on four different ways. */
  private crossings(w: Walk, cum: number[]): number {
    const L = w.line;
    const S = 60;
    const cells = new Map<string, number[]>();
    for (let i = 0; i < L.length - 1; i++) {
      const x0 = Math.floor(Math.min(L[i][0], L[i + 1][0]) / S), x1 = Math.floor(Math.max(L[i][0], L[i + 1][0]) / S);
      const y0 = Math.floor(Math.min(L[i][1], L[i + 1][1]) / S), y1 = Math.floor(Math.max(L[i][1], L[i + 1][1]) / S);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const key = `${gx},${gy}`;
        const list = cells.get(key);
        if (list) list.push(i);
        else cells.set(key, [i]);
      }
    }
    const hits: number[] = [];
    const seen = new Set<string>();
    cells.forEach((list) => {
      for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
        const i = Math.min(list[a], list[b]), j = Math.max(list[a], list[b]);
        if (cum[j] - cum[i + 1] < 150 || seen.has(`${i},${j}`)) continue;
        seen.add(`${i},${j}`);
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
    return -minutes - (w.again / 1000) * 15 * (1 + 2 * share) - w.cross * 30 + 3 * w.round;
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
  loop(nodeList: number[], target: number | null = null): Walk | null {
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
    const tryOne = (bends: number[], byAngle: boolean) => {
      const nodes = [...must, ...bends];
      const idx = byAngle
        ? nodes.map((_, k) => k).sort((a, b) => Math.atan2(N[nodes[a]][1] - P[1], N[nodes[a]][0] - P[0]) - Math.atan2(N[nodes[b]][1] - P[1], N[nodes[b]][0] - P[0]))
        : this.bestOrder(nodes, true);
      const order = idx.map((k) => nodes[k]);
      const k = order.join(",");
      if (tried.has(k)) return;
      tried.add(k);
      // The points alone are joined every way; bent variants only the usual way (time on a phone).
      for (const [fresh, soft] of bends.length ? STYLES.slice(0, 1) : STYLES) {
        const w = this.walk(order, true, undefined, fresh, soft);
        if (!w) continue;
        const sc = this.score(w, target);
        if (sc > bs) { bs = sc; best = w; }
      }
    };
    tryOne([], false);
    tryOne([], true);
    for (let t = 0; t < TRIES; t++) {
      const nb = 1 + Math.floor(rand() * 3);
      const b: number[] = [];
      for (let j = 0; j < nb && pool.length; j++) b.push(pool[Math.floor(rand() * pool.length)]);
      tryOne(b, rand() < 0.5);
    }
    this.loopCache.set(key, best);
    return best;
  }

  /** Not back to the car: the shortest way through the set, ending at the last point (order of the set ignored). */
  oneWay(nodeList: number[]): Walk | null {
    const sorted = [...new Set(nodeList)].sort((a, b) => a - b);
    if (!sorted.length) return null;
    return this.walk(this.bestOrder(sorted, false).map((k) => sorted[k]), false);
  }

  /** Whether a node is on the reachable part of the map. */
  reachable(node: number): boolean {
    return this.inMain[node] === 1;
  }
}

function segmentsCross(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const o = (p: [number, number], q: [number, number], r: [number, number]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * Splits long ways into pieces of about 50 m, so a tap on a path lands on that path (Peter, 22 Dec: points snapped to
 * another path), and so a point can sit part way along a way. Heights in between are interpolated.
 */
export function densify(d: PathData, piece = 50): PathData {
  const nodes = d.nodes.slice();
  const edges: PathData["edges"] = [];
  for (const e of d.edges) {
    const [a, b, len, cls, mid, trail] = e;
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
      edges.push([from, to, len / parts, cls, inner, trail]);
      from = to;
      inner = [];
    }
  }
  return { ...d, nodes, edges };
}

/** Which path file serves a place (the preview carries Kamzík's area; Posed shares it). */
export const PATH_FILES: Record<string, string> = { kamzik: "kamzik", posed: "kamzik" };

export function pathFileFor(placeSlug: string): string | null {
  return PATH_FILES[placeSlug] ?? null;
}
