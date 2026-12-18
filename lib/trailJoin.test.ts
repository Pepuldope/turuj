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

describe("trailJoin on a loop that bends away right by the car (Peter 17 Dec 2026, Posed)", () => {
  // From the car park corner A the loop makes a 600 m bend north and comes down at B, 280 m east of A, then goes
  // ~4.5 km round back to A. Getting on at B to skip the bend walked 290 m off the loop: the route looked broken.
  const m2lat = 1 / 111320;
  const m2lon = 1 / (111320 * Math.cos((49 * Math.PI) / 180));
  const loop: [number, number, number][] = [];
  const P = (x: number, y: number) => loop.push([19 + x * m2lon, 49 + y * m2lat, 500]);
  for (const [x, y] of [[0, 0], [0, 80], [0, 160], [70, 160], [140, 160], [210, 160], [280, 160], [280, 80], [280, 0]]) P(x, y);
  for (let y = -100; y >= -1600; y -= 100) P(280, y);
  for (let x = 180; x >= -500; x -= 100) P(x, -1600);
  for (let y = -1500; y <= 0; y += 100) P(-520, y);
  for (let x = -420; x <= 0; x += 105) P(x, 0);
  P(0, 0);

  it("gets on where the loop is nearest the car and walks all of it", () => {
    const j = trailJoin(loop, { lat: 49 - 10 * m2lat, lon: 19 + 5 * m2lon }, 900, true)!;
    expect(j.walk_m).toBeLessThan(20);
    expect(j.exit).toBeUndefined();
    expect(j.skip_m).toBe(0);
  });
});
