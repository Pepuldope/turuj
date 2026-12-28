import { describe, expect, it } from "vitest";
import { SPRING_TOWNS, SPRING_WEEKS, SPRING_YEAR, dayMonth, dayRange, fitsSpring } from "@/lib/springHolidays";
import { BIG_TOWNS } from "@/lib/townTrips";
import { getSpringTowns } from "@/lib/springTrips";

const ok = { kids: true, kind: "vrchol" as const, carMin: 40, walkMin: 90, maxEleM: 800, hasClosure: false };

describe("spring holidays page", () => {
  it("each week is a Monday to Friday of the holiday year", () => {
    for (const w of SPRING_WEEKS) {
      const [fm, fd] = w.from.split("-").map(Number);
      const [tm, td] = w.to.split("-").map(Number);
      expect(new Date(Date.UTC(SPRING_YEAR, fm - 1, fd)).getUTCDay()).toBe(1);
      expect(new Date(Date.UTC(SPRING_YEAR, tm - 1, td)).getUTCDay()).toBe(5);
    }
  });

  it("offers every big town", () => {
    expect([...SPRING_TOWNS].sort()).toEqual([...BIG_TOWNS].sort());
  });

  it("keeps trips short, open and fit for kids", () => {
    expect(fitsSpring(ok)).toBe(true);
    expect(fitsSpring({ ...ok, kids: false })).toBe(false);
    expect(fitsSpring({ ...ok, hasClosure: true })).toBe(false);
    expect(fitsSpring({ ...ok, kind: "roklina" })).toBe(false);
    expect(fitsSpring({ ...ok, kind: "jaskyna" })).toBe(false);
    expect(fitsSpring({ ...ok, carMin: 61 })).toBe(false);
    expect(fitsSpring({ ...ok, walkMin: 151 })).toBe(false);
    expect(fitsSpring({ ...ok, maxEleM: 1200 })).toBe(false);
    expect(fitsSpring({ ...ok, maxEleM: null })).toBe(true);
  });

  it("writes dates the Slovak way", () => {
    expect(dayMonth("03-01")).toBe("1. 3.");
    expect(dayRange("02-15", "02-19")).toBe("15.–19. 2.");
    expect(dayRange("02-27", "03-03")).toBe("27. 2.–3. 3.");
  });

  it("finds six different places for every town", async () => {
    const towns = await getSpringTowns();
    expect(towns.map((t) => t.id)).toEqual(SPRING_TOWNS);
    for (const t of towns) {
      expect(t.tiles.length).toBe(6);
      expect(new Set(t.tiles.map((x) => x.name)).size).toBe(6);
      for (const x of t.tiles) expect(x.carMin).toBeLessThanOrEqual(60);
    }
  });
});
