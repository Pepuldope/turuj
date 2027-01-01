import { describe, expect, it } from "vitest";
import { bigPhoto, climb, planNumbers, walkNumbers, walkOfVisit, walksWithoutVisit } from "@/lib/tripDone";
import type { SavedTrail } from "@/lib/savedTrips";

describe("climb", () => {
  it("adds up the way up and ignores small wobbles", () => {
    expect(climb([100, 102, 99, 101, 100])).toBe(0);
    expect(climb([100, 150, 140, 200])).toBe(110);
    expect(climb([null, 100, null, 130])).toBe(30);
    expect(climb([])).toBe(0);
  });
});

describe("planNumbers", () => {
  const path: SavedTrail["path"] = Array.from({ length: 11 }, (_, i) => [19, 48 + i * 0.001, 500 + i * 10]);
  const trail = { path, marking_runs: [], turnaround_index: 10, route: "tam-a-spat", duration_min: 60, goal: "Vrch", bbox: null } as unknown as SavedTrail;

  it("there and back: twice the length, the climb once", () => {
    const n = planNumbers({ hikeMin: 75, trail });
    expect(n.from).toBe("plan");
    expect(n.minutes).toBe(75);
    expect(n.distanceM).toBeGreaterThan(2200);
    expect(n.distanceM).toBeLessThan(2250);
    expect(n.ascentM).toBe(100);
  });

  it("a plan without a kept path has only the time", () => {
    expect(planNumbers({ hikeMin: 90 })).toEqual({ distanceM: null, minutes: 90, ascentM: null, from: "plan" });
  });
});

describe("walkNumbers", () => {
  it("takes the recording's own numbers; a flat walk has no climb", () => {
    expect(walkNumbers({ distanceM: 5604.4, ascentM: 331.2, startedAt: 0, endedAt: 168 * 60_000 })).toEqual({ distanceM: 5604, minutes: 168, ascentM: 331, from: "walk" });
    expect(walkNumbers({ distanceM: 800, ascentM: 4, startedAt: 0, endedAt: 600_000 }).ascentM).toBeNull();
  });
});

describe("bigPhoto", () => {
  it("asks Commons for the 960 px size, leaves other photos", () => {
    expect(bigPhoto("https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f7/A.jpg/250px-A.jpg")).toBe("https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f7/A.jpg/960px-A.jpg");
    expect(bigPhoto("https://images.mapillary.com/x.jpg")).toBe("https://images.mapillary.com/x.jpg");
    expect(bigPhoto(null)).toBeNull();
  });
});

describe("walks and visits", () => {
  // 1 Jan 2027 10:00 Slovak time.
  const at = Date.UTC(2027, 0, 1, 9, 0);
  const walk = { id: "w1", slug: "sitno-pocuvadlianske-jazero", startedAt: at };
  const visit = { slug: "sitno", route: "sitno-pocuvadlianske-jazero", date: "2027-01-01" };

  it("a walk belongs to the visit on its route and day", () => {
    expect(walkOfVisit([walk], visit)).toBe(walk);
    expect(walkOfVisit([walk], { ...visit, route: "sitno-pocuvadlianske-jazero/okruh" })).toBe(walk);
    expect(walkOfVisit([walk], { ...visit, date: "2026-12-31" })).toBeUndefined();
    expect(walkOfVisit([walk], { ...visit, route: "kamzik" , slug: "kamzik" })).toBeUndefined();
  });

  it("walks without a visit stay listed on their own", () => {
    expect(walksWithoutVisit([walk], [visit])).toEqual([]);
    expect(walksWithoutVisit([walk], [])).toEqual([walk]);
  });
});
