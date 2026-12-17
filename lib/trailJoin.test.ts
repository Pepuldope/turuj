import { describe, expect, it } from "vitest";
import { joinedMinutes, trailJoin } from "./trailJoin";

// A straight climb north, ~111 m between points, 50 m up each step.
const path: [number, number, number | null][] = Array.from({ length: 11 }, (_, i) => [19.0, 49.0 + i * 0.001, 500 + i * 50]);

describe("trailJoin", () => {
  it("joins where the stored walk meets the trail, not at the start it heads for", () => {
    // Parked 400 m east of point 6; the walk comes west, meets the trail at point 6, then follows it down.
    const walk = {
      line: [
        [19.0055, 49.006],
        [19.0025, 49.006],
        [19.0, 49.006],
        [19.0, 49.003],
        [19.0, 49.0],
      ] as [number, number][],
      m: 1070,
    };
    // Straight to the start is barely longer than to the trail, so the straight-line rule keeps the start.
    const j = trailJoin(path, { lat: 49.006, lon: 19.0055 }, 450, false, walk)!;
    expect(j.location).toEqual({ lat: 49.006, lon: 19.0 });
    expect(j.walk_cut).toBe(2);
    expect(j.walk_m).toBeGreaterThan(380);
    expect(j.walk_m).toBeLessThan(420);
    expect(j.skip_ascent_m).toBe(300);
  });

  it("keeps the straight-line join when the walk only meets the trail lower down", () => {
    const walk = { line: [[19.0003, 49.005], [19.0, 49.001]] as [number, number][], m: 450 };
    const j = trailJoin(path, { lat: 49.005, lon: 19.0003 }, 560, false, walk)!;
    expect(j.location).toEqual({ lat: 49.005, lon: 19.0 });
    expect(j.walk_cut).toBeUndefined();
  });

  it("keeps the start when the parking is next to it", () => {
    expect(trailJoin(path, { lat: 49.0, lon: 19.0005 }, 40, false)).toBeNull();
  });

  it("joins part-way when parked up the trail", () => {
    // Beside point 5, ~550 m from the start.
    const j = trailJoin(path, { lat: 49.005, lon: 19.0003 }, 560, false)!;
    expect(j.location).toEqual({ lat: 49.005, lon: 19.0 });
    expect(j.walk_m).toBeLessThan(30);
    expect(j.skip_m).toBeGreaterThan(1000);
    expect(j.skip_ascent_m).toBe(250);
    // Uphill costs more than downhill, and half the trail is skipped both ways.
    expect(j.skip_out).toBeGreaterThan(j.skip_back);
    expect(j.skip_out + j.skip_back).toBeCloseTo(0.5, 2);
  });

  it("walks at least 8/9 of a loop, leaving it where the car is nearest (Peter 16 Dec 2026)", () => {
    const j = trailJoin(path, { lat: 49.005, lon: 19.0003 }, 560, true)!;
    expect(j.skip_out).toBe(0);
    expect(j.skip_back).toBeLessThanOrEqual(1 / 9 + 1e-9);
  });

  it("doesn't join when the trail is no closer than the start", () => {
    expect(trailJoin(path, { lat: 48.999, lon: 19.0 }, 111, false)).toBeNull();
  });
});

describe("joinedMinutes", () => {
  it("drops the skipped share, rounded to 5", () => {
    expect(joinedMinutes(120, null)).toBe(120);
    expect(joinedMinutes(120, { skip_out: 0.3, skip_back: 0.2 })).toBe(60);
  });
});

describe("trailJoin on a long straight stretch", () => {
  // Two points 1.1 km apart: the parking sits beside the middle, far from both.
  const long: [number, number, number | null][] = [
    [19.0, 49.0, 500],
    [19.0, 49.01, 600],
  ];
  it("joins at the closest point of the line, not the nearest vertex", () => {
    const j = trailJoin(long, { lat: 49.005, lon: 19.0004 }, 560, false)!;
    expect(j.location.lat).toBeCloseTo(49.005, 4);
    expect(j.location.lon).toBeCloseTo(19.0, 5);
    expect(j.walk_m).toBeLessThan(35);
    expect(j.skip_m).toBeGreaterThan(1050);
    expect(j.skip_m).toBeLessThan(1170);
    expect(j.skip_ascent_m).toBe(50);
  });
});

describe("trailJoin on a loop from a car park off its start", () => {
  // A 1 km x 0.5 km ring starting at its south-west corner; the car park sits just west of the west side, near the
  // end of the loop (Peter 16 Dec 2026, Skalka: "the start is the parking spot").
  const dLat = 0.0045; // ~500 m
  const dLon = 0.0137; // ~1 km at 49°
  const ring: [number, number, number][] = [];
  const add = (lon: number, lat: number) => ring.push([19 + lon, 49 + lat, 500]);
  for (let k = 0; k <= 10; k++) add((dLon * k) / 10, 0); // east along the south side
  for (let k = 1; k <= 10; k++) add(dLon, (dLat * k) / 10); // north
  for (let k = 9; k >= 0; k--) add((dLon * k) / 10, dLat); // west along the north side
  for (let k = 9; k >= 0; k--) add(0, (dLat * k) / 10); // south, back to the start
  const car = { lat: 49 + dLat * 0.6, lon: 19 - 0.0004 }; // ~30 m west of the west side, 270 m up it

  it("gets on and off the loop by the car, not at the loop's start, and walks most of it", () => {
    const j = trailJoin(ring, car, 300, true)!;
    expect(j).not.toBeNull();
    expect(j.walk_m).toBeLessThan(60);
    expect(j.exit_walk_m ?? j.walk_m).toBeLessThan(60);
    expect(j.skip_out).toBe(0);
    expect(j.skip_back).toBeLessThanOrEqual(1 / 9 + 1e-9);
  });

  it("keeps the loop's start when the car is there", () => {
    expect(trailJoin(ring, { lat: 49.0002, lon: 18.9998 }, 30, true)).toBeNull();
  });
});
