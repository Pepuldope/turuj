import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isRound, loopPartner, loopTrip, orderRoutes, sameWalk } from "@/lib/loopRoute";
import type { RouteBrief, TripDetail } from "@/lib/tripSchema";

const read = (slug: string) => JSON.parse(readFileSync(join(process.cwd(), "public", "data", "trips", `${slug}.json`), "utf8")) as TripDetail;

describe("loop routes", () => {
  it("come back by another route from the same start", () => {
    const routes = read("rozhladna-dubravka").routes!;
    // Found by the start, not by slug: which route is the main one can change (C281 made short visits main).
    const other = routes.find((r) => r.slug === "rozhladna-dubravka-kubra-kyselka-ina-cesta")!;
    const hike = routes.find((r) => r !== other && r.start_name === other.start_name)!;
    expect(loopPartner(hike.slug, routes)?.slug).toBe(other.slug);
    // A route from another start is never a way back (the short visit from the upper car park was one
    // until C282 kept short visits to castles and caves; any other start checks the same thing).
    for (const r of routes.filter((r) => r.start_name !== other.start_name)) expect(loopPartner(r.slug, routes)).toBeNull();
    // Trenčiansky hrad's other path from Brezina runs mostly along the main one: not a loop.
    const hrad = read("trenciansky-hrad");
    expect(loopPartner(hrad.slug, hrad.routes!)).toBeNull();
  });

  it("go up one way and down the other, counted like the trip it starts from", () => {
    const other = read("rozhladna-dubravka-kubra-kyselka-ina-cesta");
    const hike = read("rozhladna-dubravka").routes!.find((r) => r.slug !== other.slug && r.start_name === other.start.name)!;
    const own = read(hike.slug);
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
