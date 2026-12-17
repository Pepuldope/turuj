import { describe, expect, it } from "vitest";
import { leadSentences } from "@/lib/describeSk";
import type { TripDetail } from "@/lib/tripSchema";

const trip = (kind: TripDetail["destination"]["kind"], name: string, ele: number | null, region: string | null) =>
  ({ destination: { kind, name, ele_m: ele }, region_name: region }) as unknown as TripDetail;

describe("leadSentences (17 Dec 2026: the first page says what the trip is)", () => {
  it("names the goal's kind, height and area", () => {
    expect(leadSentences(trip("vyhliadka", "Posed", 412, "Malé Karpaty"))).toBe(
      "Cieľom výletu je vyhliadka Posed (412 m n. m.) v oblasti Malých Karpát. Odmenou je výhľad do okolia."
    );
  });
  it("doesn't say the kind twice", () => {
    expect(leadSentences(trip("hrad", "Hrad Devín", null, null))).toBe("Cieľom výletu je Hrad Devín. Pri hrade si nechajte čas aj na prehliadku.");
  });
  it("adds no line for a peak", () => {
    expect(leadSentences(trip("vrchol", "Kamzík", 439, null))).toBe("Cieľom výletu je vrch Kamzík (439 m n. m.).");
  });
});
