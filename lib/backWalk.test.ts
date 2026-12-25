// Trail mode's walk back to the car or stop after the trail (lib/savedTrips.ts backWalkMin).
import { describe, expect, it } from "vitest";
import { backWalkMin, sameAccess } from "@/lib/savedTrips";
import type { SavedTrail } from "@/lib/savedTrips";
import { hikeMinutes } from "@/lib/dayPlan";

const trail = { path: [], marking_runs: [], turnaround_index: 0, route: "tam-a-spat", duration_min: 120, goal: "x", bbox: null } as unknown as SavedTrail;

describe("backWalkMin (review, Dec 2026)", () => {
  it("uses the saved walk back at the group's pace", () => {
    expect(backWalkMin({ hikeMin: 170, trail: { ...trail, back_min: 25 } }, hikeMinutes)).toBe(25);
    expect(backWalkMin({ hikeMin: 220, withKids: true, trail: { ...trail, back_min: 25 } }, hikeMinutes)).toBe(35);
    expect(backWalkMin({ hikeMin: 120, trail: { ...trail, back_min: 0 } }, hikeMinutes)).toBe(0);
  });
  it("older saves: half of what the plan counted on top of the trail, never below 0", () => {
    expect(backWalkMin({ hikeMin: 170, trail }, hikeMinutes)).toBe(25);
    expect(backWalkMin({ hikeMin: 90, trail }, hikeMinutes)).toBe(0);
    expect(backWalkMin({ hikeMin: 170 }, hikeMinutes)).toBe(0);
  });
  it("adds nothing to a custom route, whose saved time holds its walk back", () => {
    expect(backWalkMin({ hikeMin: 170, trail, custom: {} as never }, hikeMinutes)).toBe(0);
  });
});

describe("a saved plan's car park, stop, Pešo and stay (review, Dec 2026)", () => {
  it("counts a plan saved before access existed as the defaults", () => {
    const defaults = { parking: 0, stop: null, walking: false, stay: null };
    expect(sameAccess(undefined, defaults)).toBe(true);
    expect(sameAccess(undefined, { ...defaults, parking: 1 })).toBe(false);
    expect(sameAccess(undefined, { ...defaults, stop: 2 })).toBe(true);
    expect(sameAccess({ ...defaults, stay: 40 }, { ...defaults, stay: 40 })).toBe(true);
    expect(sameAccess({ ...defaults, walking: true }, defaults)).toBe(false);
    expect(sameAccess({ ...defaults, stop: 2 }, { ...defaults, stop: 1 })).toBe(false);
  });
});
