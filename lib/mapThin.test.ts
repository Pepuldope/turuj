import { describe, expect, it } from "vitest";
import { thinPois } from "@/lib/mapThin";
import type { Poi } from "@/lib/types";

let n = 0;
const poi = (kind: Poi["kind"], detour_min: number | null, pop: number | null = null): Poi => ({
  id: `p${n++}`,
  trail_id: "t",
  kind,
  name: `x${n}`,
  location: { lat: 48 + n * 0.001, lon: 17 },
  note: null,
  along_m: null,
  detour_min,
  pop,
});

describe("thinPois", () => {
  it("keeps places on the walk and folds the rest of a crowded kind into one pin", () => {
    const onWalk = poi("obcerstvenie", null, 1);
    const off = Array.from({ length: 30 }, (_, i) => poi("obcerstvenie", 10, i));
    const { shown, folded } = thinPois([onWalk, ...off], new Set(), new Set());
    expect(shown).toContain(onWalk);
    expect(shown).toHaveLength(4);
    // the best known ones stay
    expect(shown.filter((p) => p !== onWalk).map((p) => p.pop)).toEqual([29, 28, 27]);
    expect(folded).toHaveLength(1);
    expect(folded[0].n).toBe(27);
  });

  it("shows the visitor's stops and opened kinds in full", () => {
    const off = Array.from({ length: 6 }, (_, i) => poi("vyhliadka", 5, i));
    const kept = thinPois(off, new Set([off[0].id]), new Set());
    expect(kept.shown).toContain(off[0]);
    expect(thinPois(off, new Set(), new Set(["vyhliadka"])).folded).toHaveLength(0);
  });

  it("never makes a +1 pin", () => {
    const off = Array.from({ length: 4 }, () => poi("pramen", 5));
    const { shown, folded } = thinPois(off, new Set(), new Set());
    expect(shown).toHaveLength(4);
    expect(folded).toHaveLength(0);
  });
});
