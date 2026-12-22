import { describe, expect, it } from "vitest";
import { LUNCH_MAX, LUNCH_STEP, clockMin, lunchLength, lunchOutside, walkPosition } from "@/lib/lunch";

describe("the lunch break's time and length", () => {
  it("puts lunch where the walk is at the exact minute", () => {
    expect(walkPosition(37, 200, [])).toBeCloseTo(0.185);
    // 20 minutes stood at a viewpoint before it.
    expect(walkPosition(120, 200, [{ at: 0.25, min: 20 }])).toBeCloseTo(0.5);
    // A stop later on the way doesn't move it.
    expect(walkPosition(60, 200, [{ at: 0.8, min: 20 }])).toBeCloseTo(0.3);
  });
  it("puts lunch right after a pause the time falls into", () => {
    expect(walkPosition(105, 200, [{ at: 0.5, min: 15 }])).toBe(0.5);
    expect(walkPosition(115, 200, [{ at: 0.5, min: 15 }])).toBeCloseTo(0.5);
  });
  it("stays on the walk when the time is before or after it", () => {
    expect(walkPosition(-30, 200, [])).toBe(0);
    expect(walkPosition(900, 200, [{ at: 0.5, min: 15 }])).toBe(1);
    expect(lunchOutside("08:00", "09:10", "14:00")).toBe("before");
    expect(lunchOutside("15:00", "09:10", "14:00")).toBe("after");
    expect(lunchOutside("12:35", "09:10", "14:00")).toBeNull();
    expect(lunchOutside(undefined, "09:10", "14:00")).toBeNull();
  });
  it("keeps the length whole and within the limits", () => {
    expect(lunchLength(0)).toBe(LUNCH_STEP);
    expect(lunchLength(47.4)).toBe(47);
    expect(lunchLength(999)).toBe(LUNCH_MAX);
    expect(clockMin("12:35")).toBe(755);
  });
});
