import { describe, expect, it } from "vitest";
import { aboutTrip, leadSentences } from "@/lib/describeSk";
import type { TrailDetail } from "@/lib/types";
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

describe("aboutTrip first paragraph (18 Dec 2026: the place before our routes)", () => {
  const goal = { lat: 48.9, lon: 20.4 };
  const near = { lat: 48.905, lon: 20.4 };
  const far = { lat: 49.0, lon: 20.4 };
  const t = {
    destination: { kind: "roklina", name: "Prielom Hornádu", ele_m: 533, location: goal },
    region_name: null,
    route: "tam-a-spat",
    difficulty: "stredna",
    distance_m: 15300,
    ascent_m: 689,
    duration_min: 345,
    start: { ele_m: null },
    max_ele_m: null,
    marked_share: 1,
    family_friendly: false,
    description: "",
    parking: null,
    transit: null,
  } as unknown as TripDetail;
  const poi = (kind: string, name: string, location: { lat: number; lon: number }, pop: number) => ({ id: name, kind, name, location, detour_min: null, along_m: 0, pop });
  const detail = { pois: [poi("hrad", "Marcelov hrad", near, 60), poi("vyhliadka", "Ďaleká", far, 90), poi("obcerstvenie", "Bufet", near, 99)], fees: [], closures: [] } as unknown as TrailDetail;
  const routes = [
    { slug: "a", duration_min: 45 },
    { slug: "b", duration_min: 465 },
    { slug: "b/okruh", duration_min: 500 },
  ];
  const first = aboutTrip({ trip: t, detail, town: null, driveMin: null, walk: null, routes })[0].replace(/\u00a0/g, " ");
  it("names well-known places next to the goal, without the kind twice, and not food", () => {
    expect(first).toContain("Neďaleko sú aj Marcelov hrad.");
    expect(first).not.toContain("Ďaleká");
    expect(first).not.toContain("Bufet");
  });
  it("says how many routes we offer, loops made of two routes not counted", () => {
    expect(first).toContain("Pripravili sme sem 2 trasy, od 45 min do 7 h 45 min chôdze.");
  });
});

describe("aboutTrip getting there (walk-through 23 Dec 2026: the stop said 50 m here and 6 m in Dobré vedieť)", () => {
  const t = {
    destination: { kind: "vrchol", name: "Kamzík", ele_m: 439, location: { lat: 48.18, lon: 17.09 } },
    region_name: null,
    route: "okruh",
    difficulty: "lahka",
    distance_m: 4900,
    ascent_m: 138,
    duration_min: 105,
    start: { ele_m: null },
    max_ele_m: null,
    marked_share: 0.3,
    family_friendly: true,
    description: "",
    parking: null,
    transit: { name: "Kamzík", mode: "autobus", walk_m: 50 },
  } as unknown as TripDetail;
  const stop = { name: "Kamzík", mode: "autobus", distance_m: 6, join: null };
  it("takes the stop's distance from the same place as Dobré vedieť", () => {
    const detail = { pois: [], fees: [], closures: [], transitStops: [stop] } as unknown as TrailDetail;
    const text = aboutTrip({ trip: t, detail, town: null, driveMin: null, walk: null, routes: [] }).join(" ").replace(/\u00a0/g, " ");
    expect(text).toContain("Kamzík je 6 m od štartu.");
    expect(text).not.toContain("50 m");
  });
});
