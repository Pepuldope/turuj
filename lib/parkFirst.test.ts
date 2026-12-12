import { describe, expect, it } from "vitest";
import { buildParkFirst, rotateLoop, sideOf } from "@/lib/parkFirst";
import type { TripDetail } from "@/lib/tripSchema";

// A square loop round a goal and a there-and-back to it from the south; car parks on the loop's two corners.
const goal = { lat: 48.5, lon: 19.0 };
const ring: [number, number, number][] = [];
for (let i = 0; i <= 40; i++) {
  const a = (i / 40) * 2 * Math.PI;
  ring.push([19.0 + 0.01 * Math.sin(a), 48.5 - 0.007 * Math.cos(a), 500]);
}
const up: [number, number, number][] = Array.from({ length: 30 }, (_, i) => [19.0, 48.47 + i * 0.001, 300 + i * 5] as [number, number, number]);

const park = (lat: number, lon: number, osm: string) => ({ name: null, location: { lat, lon }, walk_m: 20, fee: false, osm });

function trip(slug: string, route: "okruh" | "tam-a-spat", path: [number, number, number][], parking: ReturnType<typeof park>, alts: ReturnType<typeof park>[] = []): TripDetail {
  return {
    slug,
    route,
    path,
    turnaround_index: route === "okruh" ? 20 : path.length - 1,
    duration_min: 120,
    distance_m: 6000,
    ascent_m: 200,
    destination: { name: "Vrch", kind: "vrchol", location: goal, ele_m: 600, osm: null },
    start: { name: "Dolina", location: parking.location, ele_m: 300, osm: null },
    parking,
    parking_alternatives: alts,
    pois: [{ kind: "vyhliadka", name: "Vyhliadka", location: { lat: 48.5, lon: 19.0101 }, osm: "node/1" }],
    variant_of: slug === "vrch" ? undefined : "vrch",
    routes: [
      { slug: "vrch", route_label: null, start_name: "Dolina", parking: true, transit: false, duration_min: 120, distance_m: 6000, ascent_m: 200, up: [] },
      { slug: "vrch-juh", route_label: "Z juhu", start_name: "Juh", parking: true, transit: false, duration_min: 120, distance_m: 6000, ascent_m: 200, up: [] },
    ],
  } as unknown as TripDetail;
}

describe("buildParkFirst", () => {
  const south = park(48.493, 19.0, "way/1");
  const east = park(48.5, 19.0102, "way/2");
  const low = park(48.47, 19.0003, "way/3");
  const loop = trip("vrch", "okruh", ring, south, [east]);
  const hike = trip("vrch-juh", "tam-a-spat", up, low);
  const m = buildParkFirst(loop, [loop, hike]);

  it("starts the loop from every car park on it", () => {
    const withLoop = m.parks.filter((p) => p.options.some((o) => o.slug === "vrch"));
    expect(withLoop.length).toBe(2);
    const fromEast = withLoop.find((p) => p.options.some((o) => o.parkIndex === 1))!;
    const o = fromEast.options.find((x) => x.slug === "vrch")!;
    // Walked from the east car park: the line starts there.
    expect(Math.abs(o.line[0][1] - 19.01)).toBeLessThan(0.001);
    expect(o.loop).toBe(true);
  });

  it("keeps a there-and-back from its own car park, not from one by the goal", () => {
    const fromLow = m.parks.find((p) => p.options.some((o) => o.slug === "vrch-juh" && !o.partial));
    expect(fromLow).toBeTruthy();
    // The loop's south car park sits on the hike's last stretch: too near the top to count as that hike.
    const southPark = m.parks.find((p) => p.options.some((o) => o.slug === "vrch" && o.parkIndex === 0))!;
    expect(southPark.options.some((o) => o.slug === "vrch-juh")).toBe(false);
  });

  it("lists the stops a route passes", () => {
    const east = m.parks.flatMap((p) => p.options).find((o) => o.slug === "vrch")!;
    expect(east.stops).toEqual(["node/1"]);
  });

  it("loses no route", () => {
    const slugs = new Set([...m.parks.flatMap((p) => p.options.map((o) => o.slug)), ...m.noCar.map((o) => o.slug)]);
    expect([...slugs].sort()).toEqual(["vrch", "vrch-juh"]);
  });
});

describe("helpers", () => {
  it("rotates a closed loop without doubling its corner", () => {
    const l: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]];
    expect(rotateLoop(l, 2)).toEqual([[1, 1], [1, 0], [0, 0], [0, 1], [1, 1]]);
  });
  it("names the side of the goal", () => {
    expect(sideOf(goal, { lat: 48.49, lon: 19.0 })).toBe("na juhu");
    expect(sideOf(goal, { lat: 48.5, lon: 19.02 })).toBe("na východe");
  });
});
