import { describe, expect, it } from "vitest";
import { GUIDES } from "@/content/miesta";
import type { PlaceGuide } from "@/content/miesta/types";
import { guideProblems } from "@/lib/placeGuides";


const sample: PlaceGuide = {
  place: "x",
  verifiedOn: "2026-11-29",
  by: "P.N.",
  recheckBy: "2027-03-01",
  route: ["Hrad je otvorený celý rok."],
  sources: [{ label: "Hrad", url: "https://example.org" }],
};

describe("place guides", () => {
  it("every guide passes the content check and sits under its own slug", () => {
    for (const [slug, g] of Object.entries(GUIDES)) {
      expect(g.place).toBe(slug);
      expect(guideProblems(g)).toEqual([]);
    }
  });

  it("catches a status word without a date and a source", () => {
    expect(guideProblems(sample)).toHaveLength(1);
    expect(guideProblems({ ...sample, route: ["Hrad je podľa [správcu](https://example.org) otvorený, overené 29. 11. 2026."] })).toEqual([]);
  });
});
