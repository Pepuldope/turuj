import { closureRulesStale, isClosureActive } from "@/lib/closures";
import { todayIso } from "@/lib/homeOrder";

/** A closure rule's dates (data/closure-rules.json), as the page gets them. */
export interface ClosureDates {
  id: string;
  kind: "rocna" | "jednorazova";
  starts_on: string;
  ends_on: string;
  verified_on: string;
}

/**
 * The rules whose stretches no custom route may use: in force today or within the next 30 days (the day is picked
 * later, usually soon), and every rule not checked for 13 months (missing or old data never reads as open).
 */
export function closedRuleIds(rules: ClosureDates[], now: Date = new Date()): string[] {
  const today = todayIso(now);
  const soon = todayIso(new Date(now.getTime() + 30 * 86400000));
  return rules
    .filter((r) => {
      const c = { ...r, trail_id: "", reason: "", source_url: "" };
      return isClosureActive(c, today) || isClosureActive(c, soon) || closureRulesStale(r.verified_on, today);
    })
    .map((r) => r.id);
}

/** Site closures (a cave or castle shut for the season): the walk round them stays open, the trip page warns. */
const SITE_RULE = /^(ssj|hrad|jaskyna)-/;

/**
 * Trail closures that the path maps cannot draw (the rule names no sections or route refs, only probes, e.g. TANAP's
 * winter closure of the whole Juráňova dolina). The page is built ahead, so the dates are checked in the browser:
 * while one of these is in force (closedRuleIds), the place gets no custom route at all.
 */
export function unmappedTrailRules<R extends ClosureDates & { reason: string; selector?: unknown }>(tripRuleIds: string[], rules: R[]): R[] {
  return rules.filter((r) => {
    if (!tripRuleIds.includes(r.id) || SITE_RULE.test(r.id)) return false;
    const sel = (r.selector ?? {}) as { sections?: unknown[]; route_refs?: unknown[] };
    return !sel.sections?.length && !sel.route_refs?.length;
  });
}

/** A walk point this close to a closure rule's stretch crosses it, metres (as the pipeline matches ways, 25 m). */
const CROSS_M = 20;

/**
 * Every closure rule whose stretches the walk uses, whatever their dates (outside review, Dec 2026: a route saved in
 * December checked closures only for the next 30 days, so the Malá Fatra spring closure never reached its plan).
 * `raw` is the place's path map as loaded (its `closures` name edges of that file); `line` the walk in the same metres.
 */
export function crossedRules(raw: { nodes: number[][]; edges: (readonly unknown[])[]; closures?: Record<string, number[]> }, line: readonly (readonly [number, number])[]): string[] {
  if (!raw.closures || line.length === 0) return [];
  const cell = 50;
  const grid = new Map<string, [number, number][]>();
  for (const [x, y] of line) {
    const key = `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;
    const list = grid.get(key);
    if (list) list.push([x, y]);
    else grid.set(key, [[x, y]]);
  }
  const near = (x: number, y: number) => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const [px, py] of grid.get(`${cx + dx}:${cy + dy}`) ?? []) if (Math.hypot(px - x, py - y) <= CROSS_M) return true;
    return false;
  };
  const out: string[] = [];
  for (const [id, ks] of Object.entries(raw.closures)) {
    let hits = 0;
    let all = 0;
    for (const k of ks) {
      const e = raw.edges[k];
      if (!e) continue;
      const a = raw.nodes[e[0] as number];
      const b = raw.nodes[e[1] as number];
      const mid = (e[4] as number[] | undefined) ?? [];
      const pts: [number, number][] = [[a[0], a[1]]];
      for (let i = 0; i + 1 < mid.length; i += 2) pts.push([mid[i], mid[i + 1]]);
      pts.push([b[0], b[1]]);
      // Along the edge every ~10 m: the walk's line is thinned, so its points may fall between the edge's.
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 10));
        for (let j = 0; j < n; j++) {
          all++;
          if (near(ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n)) hits++;
        }
      }
      if (hits >= 7) break;
    }
    // At least ~60 m along the rule's stretch (a path crossing it touches about 40 m), or all of a short one.
    if (hits >= 7 || (all > 0 && hits === all)) out.push(id);
  }
  return out.sort();
}
