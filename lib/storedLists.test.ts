import { afterEach, describe, expect, it, vi } from "vitest";
import { isSavedTrip, readSavedTrips } from "@/lib/savedTrips";

// Night test 22 Dec 2026: one broken entry in the stored list crashed Moje výlety, every trip page and home.

const good = { slug: "sitno", name: "Sitno", date: "2027-01-01", time: "08:00", start: null, driveMin: null, hikeMin: 135, sun: { lat: 48.4, lon: 18.9 }, savedAt: "2026-12-22T21:00:00.000Z", offline: "ok" };

function withStorage(value: string) {
  const store = new Map([["turuj-saved-trips", value]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
}

afterEach(() => vi.unstubAllGlobals());

describe("isSavedTrip", () => {
  it("takes a full plan", () => {
    expect(isSavedTrip(good)).toBe(true);
    expect(isSavedTrip({ ...good, time: "8:05" })).toBe(true);
  });
  it("refuses what a page can't draw", () => {
    for (const bad of [null, 3, "sitno", [], { slug: "sitno" }, { ...good, slug: "" }, { ...good, date: undefined }, { ...good, date: "1. 1." }, { ...good, time: null }, { ...good, sun: null }, { ...good, sun: { lat: "48" } }])
      expect(isSavedTrip(bad)).toBe(false);
  });
});

describe("readSavedTrips", () => {
  it("leaves out broken entries and keeps the rest", () => {
    withStorage(JSON.stringify([null, good, { slug: "x" }]));
    expect(readSavedTrips().map((t) => t.slug)).toEqual(["sitno"]);
  });
  it("reads a clean list as stored", () => {
    withStorage(JSON.stringify([good, { ...good, slug: "krivan" }]));
    expect(readSavedTrips()).toHaveLength(2);
  });
  it("is empty for something that isn't a list", () => {
    withStorage("{");
    expect(readSavedTrips()).toEqual([]);
    withStorage("{}");
    expect(readSavedTrips()).toEqual([]);
  });
});

describe("readVisits", () => {
  it("leaves out broken visits and keeps the rest", async () => {
    const { readVisits, isVisit } = await import("@/lib/visits");
    const ok = { id: "a", slug: "sitno", route: "sitno", name: "Sitno", date: "2026", from: "manual", at: 1 };
    const store = new Map([["turuj-visits", JSON.stringify([null, ok, { id: "b" }])]]);
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(readVisits().map((v) => v.id)).toEqual(["a"]);
    expect(isVisit({ ...ok, date: undefined })).toBe(true);
    expect(isVisit({ ...ok, slug: null })).toBe(false);
  });
});
