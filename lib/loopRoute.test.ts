import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isRound, loopPartner, loopTrip, orderRoutes, sameWalk } from "@/lib/loopRoute";
import type { RouteBrief, TripDetail } from "@/lib/tripSchema";

const dir = join(process.cwd(), "public", "data", "trips");
const read = (slug: string) => JSON.parse(readFileSync(join(dir, `${slug}.json`), "utf8")) as TripDetail;

/** A place with a hike and another route back from the same start. Rozhľadňa Dúbravka first; any other
 *  place when a rebuild routes it differently (routing weights change, Peter 11 Dec 2026). */
function loopPair(): { place: string; hike: string; other: string } {
  const places = ["rozhladna-dubravka", ...readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5))];
  for (const place of places) {
    if (!existsSync(join(dir, `${place}.json`))) continue;
    const t = read(place);
    if (!t.routes || t.variant_of) continue;
    for (const r of t.routes) {
      const p = loopPartner(r.slug, t.routes);
      if (p && p.start_name === r.start_name && existsSync(join(dir, `${p.slug}.json`)) && existsSync(join(dir, `${r.slug}.json`)))
        return { place, hike: r.slug, other: p.slug };
    }
  }
  throw new Error("no place with a loop");
}

describe("loop routes", () => {
  it("come back by another route from the same start", () => {
    const pair = loopPair();
    const routes = read(pair.place).routes!;
    const other = routes.find((r) => r.slug === pair.other)!;
    const hike = routes.find((r) => r.slug === pair.hike)!;
    expect(loopPartner(hike.slug, routes)?.slug).toBe(other.slug);
    // A route from another start is never a way back (the short visit from the upper car park was one
    // until C282 kept short visits to castles and caves; any other start checks the same thing).
    for (const r of routes) {
      const p = loopPartner(r.slug, routes);
      if (!p) continue;
      // within 300 m of the same start (lib/loopRoute.ts SAME_START_M)
      const [a, b] = [r.up[0], p.up[0]];
      const m = Math.hypot((a[0] - b[0]) * 111320 * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * 110540);
      expect(m).toBeLessThanOrEqual(300);
    }
    // A second path that runs mostly along the first is not a loop (was Trenčiansky hrad from Brezina,
    // until a rebuild routed it apart: built here so the rule holds whatever the data says).
    const line = (dx: number) => Array.from({ length: 40 }, (_, i) => [18 + i * 0.0005, 48.9 + (i > 5 && i < 9 ? dx : 0)] as [number, number]);
    const brief = (slug: string, up: [number, number][]) => ({ slug, up, start_name: "A", duration_min: 60, route_label: null }) as unknown as RouteBrief;
    const twins = [brief("a", line(0)), brief("b", line(0.001))];
    expect(loopPartner("a", twins)).toBeNull();
  });

  it("go up one way and down the other, counted like the trip it starts from", () => {
    const pair = loopPair();
    const other = read(pair.other);
    const own = read(pair.hike);
    const loop = loopTrip(own, other);
    expect(loop.route).toBe("okruh");
    expect(loop.path).toHaveLength(own.path.length + other.path.length - 1);
    expect(loop.path[loop.turnaround_index]).toEqual(own.path[own.path.length - 1]);
    expect(loop.path[loop.path.length - 1]).toEqual(other.path[0]);
    for (const r of loop.marking_runs) {
      expect(r.from).toBeGreaterThanOrEqual(0);
      expect(r.to).toBeLessThan(loop.path.length);
      expect(r.from).toBeLessThanOrEqual(r.to);
    }
    // Between the two there-and-back walks it is made of.
    const [lo, hi] = [own.duration_min, other.duration_min].sort((a, b) => a - b);
    expect(loop.duration_min).toBeGreaterThanOrEqual(lo - 10);
    expect(loop.duration_min).toBeLessThanOrEqual(hi + 10);
    expect(loop.gpx_url).toBe("");
    // The box covers the whole loop, so a picked loop is fitted whole on the map (Peter, 9 Dec 2026).
    const [w, s, e, n] = loop.bbox;
    for (const [lon, lat] of loop.path) {
      expect(lon).toBeGreaterThanOrEqual(w - 1e-5);
      expect(lon).toBeLessThanOrEqual(e + 1e-5);
      expect(lat).toBeGreaterThanOrEqual(s - 1e-5);
      expect(lat).toBeLessThanOrEqual(n + 1e-5);
    }
  });
});

describe("orderRoutes", () => {
  const r = (slug: string, route_label: string | null) => ({ slug, route_label }) as RouteBrief;
  it("puts the main route, Iným chodníkom and the loops first, the rest after them as they were", () => {
    const routes = [r("a", "Hlavná cesta"), r("b", "Iná cesta"), r("c", "Kratšia"), r("d", "Iným chodníkom"), r("a/okruh", "Okruh"), r("d/okruh", "Okruh 2")];
    expect(orderRoutes(routes).map((x) => x.slug)).toEqual(["a", "d", "a/okruh", "d/okruh", "b", "c"]);
  });
  it("counts a route without a label as the main one", () => {
    expect(orderRoutes([r("b", "Iná cesta"), r("a", null)]).map((x) => x.slug)).toEqual(["a", "b"]);
  });
});

describe("loops that are the same walk (Rozhľadňa na Kamzíku, Peter 2026-12-10)", () => {
  const ring = (dx: number) => Array.from({ length: 40 }, (_, i) => [17.1 + dx + 0.005 * Math.cos((i / 40) * 2 * Math.PI), 48.18 + 0.003 * Math.sin((i / 40) * 2 * Math.PI)] as [number, number]);
  it("one walk from two car parks is the same walk; a walk next door is not", () => {
    const a = ring(0);
    expect(sameWalk(a, [...a.slice(10), ...a.slice(0, 10)])).toBe(true);
    expect(sameWalk(a, ring(0.02))).toBe(false);
  });
  it("a route that ends where it starts is round and never half of a put-together loop", () => {
    const r = (slug: string, up: [number, number][]) => ({ slug, route_label: null, up, duration_min: 60 }) as unknown as RouteBrief;
    const round = r("x-prechadzka", ring(0));
    expect(isRound(round)).toBe(true);
    expect(loopPartner("x-prechadzka", [round, r("x", [[17.105, 48.18], [17.11, 48.19]])])).toBeNull();
  });
});
