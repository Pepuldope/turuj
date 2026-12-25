import { describe, expect, it } from "vitest";
import { SAFE_MARGIN_MIN } from "@/lib/dayPlan";
import { buildWalk, locate, timing } from "@/lib/onTrail";
import type { WalkTrip } from "@/lib/onTrail";
import type { Poi } from "@/lib/tripSchema";
import { ahead, livePlan, stopsOnWalk, trailStops } from "@/lib/wayAhead";

// The same straight walk as onTrail.test.ts: north, a point every ~11 m, 1.1 km, red then blue.
const path: WalkTrip["path"] = Array.from({ length: 101 }, (_, i) => [19, 48 + i * 0.0001, 500]);
const runs = [
  { from: 0, to: 40, colour: "red" as const },
  { from: 40, to: 100, colour: "blue" as const },
];
const there: WalkTrip = { path, marking_runs: runs, turnaround_index: 100, route: "tam-a-spat" };
const at = (i: number, east = 0) => ({ lat: 48 + i * 0.0001, lon: 19 + east });
const poi = (name: string, i: number, extra: Partial<Poi> = {}): Poi => ({ kind: "chata", name, location: at(i, 0.0005), osm: null, ...extra });

describe("wayAhead", () => {
  const walk = buildWalk(there)!;

  it("keeps the places on the walk, one per place, without side trips or the goal", () => {
    const got = trailStops(
      [poi("Chata", 60), poi("Chata", 61), poi("Koliba", 50, { kind: "obcerstvenie", detour_min: 10 }), poi("Vrch", 100, { kind: "vyhliadka" }), poi("Prameň", 30, { kind: "pramen" })],
      "Vrch"
    );
    expect(got.map((s) => s.name)).toEqual(["Chata", "Prameň"]);
  });

  it("puts a there-and-back stop on the way up and on the way down, and the goal between", () => {
    const stops = stopsOnWalk(walk, trailStops([poi("Chata", 60), poi("Prameň", 30, { kind: "pramen" })], "Vrch"), "Vrch");
    expect(stops.map((s) => s.name)).toEqual(["Prameň", "Chata", "Vrch", "Chata", "Prameň"]);
    expect(stops[2].kind).toBe("ciel");
    expect(stops[1].m).toBeGreaterThan(640);
    expect(stops[1].m).toBeLessThan(690);
    expect(stops[2].h).toBeCloseTo(0.5, 2);
  });

  it("shows one place per spot, the more useful kind", () => {
    const stops = stopsOnWalk(walk, trailStops([poi("Bufet", 60, { kind: "obcerstvenie" }), poi("Chata", 61)], "Vrch"), "Vrch");
    expect(stops.map((s) => s.name)).toEqual(["Chata", "Vrch", "Chata"]);
  });

  it("says what comes next, nearest first, with the time it is reached", () => {
    const stops = stopsOnWalk(walk, trailStops([poi("Chata", 60), poi("Prameň", 30, { kind: "pramen" })], "Vrch"), "Vrch");
    const now = new Date(Date.UTC(2026, 11, 22, 10, 0));
    const way = ahead(locate(walk, at(20), null), stops, 60, now);
    expect(way.colour).toBe("red");
    expect(way.next?.colour).toBe("blue");
    expect(way.stops.map((s) => s.name)).toEqual(["Prameň", "Chata", "Vrch"]);
    // The goal is half of a 60-minute walk; from 10 % of the way that is 24 minutes on.
    expect(way.stops[2].at.getTime() - now.getTime()).toBe(24 * 60000);
    // On the way down only what is still ahead.
    const top = locate(walk, at(99), 90);
    const down = ahead(locate(walk, at(50), top.memo), stops, 60, now);
    expect(down.stops.map((s) => s.name)).toEqual(["Prameň"]);
  });

  it("gives the app a small plan that keeps the safe margin before sunset", () => {
    const sunset = new Date(Date.UTC(2026, 11, 22, 14, 58));
    const plan = livePlan({ slug: "vrch", name: "Vrch", goal: "Vrch", stops: [] }, walk, 61, sunset, 0);
    expect(plan.points).toHaveLength(201);
    expect(plan.c).toHaveLength(200);
    expect(plan.c[0]).toBe(1);
    expect(plan.c[60]).toBe(2);
    expect(plan.h[200]).toBe(1);
    expect(plan.backBy).toBe(sunset.getTime() - SAFE_MARGIN_MIN * 60000);
    // The way down is half of 61 min, rounded up to 31; 14:28 - 31 min = 13:57, rounded down to 13:55.
    expect(plan.turnBy).toBe(Date.UTC(2026, 11, 22, 13, 55));
    expect(plan.stops).toEqual([{ name: "Vrch", kind: "ciel", m: Math.round(walk.m[100]), h: 0.5 }]);
  });

  it("counts the walk back to the car, so the lock screen says the same time as the trail screen", () => {
    const sunset = new Date(Date.UTC(2026, 11, 22, 14, 58));
    const now = new Date(Date.UTC(2026, 11, 22, 10, 0));
    for (const backMin of [0, 12, 25]) {
      const plan = livePlan({ slug: "vrch", name: "Vrch", goal: "Vrch", stops: [] }, walk, 61, sunset, backMin);
      expect(plan.turnBy).toBe(timing(locate(walk, at(20), null), 61, now, sunset, backMin).latestAtGoal!.getTime());
    }
    // 14:28 - 31 min down - 25 min to the car = 13:32, rounded down to 13:30.
    expect(livePlan({ slug: "vrch", name: "Vrch", goal: "Vrch", stops: [] }, walk, 61, sunset, 25).turnBy).toBe(Date.UTC(2026, 11, 22, 13, 30));
  });
});
