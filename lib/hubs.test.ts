import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HUB_MIN, REGION_IN, THEMES, buildHubs, hubTitle, hubsOfTrip } from "@/lib/hubs";
import type { TripSummary } from "@/lib/tripSchema";

const trips = (JSON.parse(readFileSync("public/data/trips/list.json", "utf8")) as { trips: TripSummary[] }).trips;
const hubs = buildHubs(trips);
const paths = new Set(hubs.map((h) => h.path));

describe("hub pages (C250)", () => {
  it("region ids and theme ids never share a /vylety/{x} address", () => {
    for (const th of THEMES) expect(Object.keys(REGION_IN)).not.toContain(th.id);
  });

  it("every path is unique and every region + theme hub has enough trips", () => {
    expect(paths.size).toBe(hubs.length);
    for (const h of hubs) if (h.region && h.theme) expect(h.trips.length).toBeGreaterThanOrEqual(HUB_MIN);
  });

  it("each trip page only links hubs that are built", () => {
    for (const t of trips) for (const l of hubsOfTrip(t)) expect(paths, `${t.slug} -> ${l.path}`).toContain(l.path);
  });

  it("titles read as Slovak phrases", () => {
    const fatra = hubs.find((h) => h.path === "/vylety/mala-fatra/s-detmi");
    expect(fatra && hubTitle(fatra)).toBe("Výlety s deťmi v Malej Fatre");
    expect(hubTitle(hubs.find((h) => h.path === "/vylety/hrady")!)).toBe("Hrady na Slovensku");
  });
});
