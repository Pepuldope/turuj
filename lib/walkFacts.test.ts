import { describe, expect, it } from "vitest";
import { approachFor, skippedNote, walkFacts } from "./walkFacts";
import { approachMin } from "./dayPlan";
import { parkingTeaser } from "./tripAnswers";
import type { ParkingLot } from "./types";

/** A car park 150 m from the trail that joins it part-way up (Devín): the stretch below is skipped. */
const join = { location: { lat: 48, lon: 17 }, walk_m: 150, skip_out: 0.2, skip_back: 0.2, skip_m: 300, skip_ascent_m: 20 };
const trail = { distance_m: 3000, ascent_m: 200, duration_min: 60 };

describe("parking lines agree", () => {
  it("never says 'right on the trail' next to '150 m od trasy'", () => {
    const lot = { name: "Parkovisko", walk_m: 150, fee: false, join } as unknown as ParkingLot;
    const facts = walkFacts(trail, { join });
    const note = skippedNote(false, facts.approachMin);
    const teaser = parkingTeaser("sk", lot);
    expect(facts.approachMin).toBeGreaterThan(0);
    expect(teaser).toContain("150 m od trasy");
    expect(note).not.toContain("priamo pri trase");
  });

  it("says 'right on the trail' only when the walk to it is under 150 m, in both lines", () => {
    const near = { ...join, walk_m: 40 };
    const lot = { name: "Parkovisko", walk_m: 40, fee: false, join: near } as unknown as ParkingLot;
    const facts = walkFacts(trail, { join: near });
    expect(facts.approachMin).toBe(0);
    expect(skippedNote(false, facts.approachMin)).toContain("priamo pri trase");
    expect(parkingTeaser("sk", lot)).toContain("pri trase");
  });
});

describe("the walk to the trail (review, Dec 2026)", () => {
  const trail = { distance_m: 5000, ascent_m: 300, duration_min: 120 };
  it("counts the stored path when it is longer than the straight-line guess", () => {
    // A stop 300 m from the start in a straight line, but 2.9 km round on real paths.
    const f = walkFacts(trail, { join: null, distance_m: 300, walk: { m: 2883, min: 35 } });
    expect(f.approachMin).toBe(35);
    expect(f.min).toBe(120 + 2 * 35);
    expect(f.m).toBe(5000 + 2 * 2883);
    expect(approachFor({ join: null, distance_m: 300, walk: { m: 2883, min: 35 } })).toBe(35);
  });
  it("keeps the straight-line guess when the path is shorter or under 150 m", () => {
    expect(walkFacts(trail, { join: null, walk_m: 1000, walk: { m: 1100, min: 5 } }).approachMin).toBe(approachMin(1000));
    expect(walkFacts(trail, { join: null, walk_m: 100, walk: { m: 120, min: 2 } }).approachMin).toBe(0);
  });
  it("uses the path only when it leads where the walk joins the trail", () => {
    const join = { walk_m: 400, skip_out: 0.1, skip_back: 0.1, skip_m: 600, skip_ascent_m: 50 };
    expect(walkFacts(trail, { join, walk: { m: 3000, min: 40 } }).approachMin).toBe(approachMin(400));
    expect(walkFacts(trail, { join: { ...join, walk_cut: 3 }, walk: { m: 3000, min: 40 } }).approachMin).toBe(40);
  });
});
