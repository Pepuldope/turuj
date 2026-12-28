// After an account sync: reminders and offline copies follow what another device did (outside review, Dec 2026).
import { describe, expect, it } from "vitest";
import { eveToCancel, routesLeft } from "@/lib/savedTrips";
import type { SavedTrip } from "@/lib/savedTrips";

const plan = (slug: string, extra: Partial<SavedTrip> = {}) =>
  ({ slug, name: slug, date: "2027-01-09", time: "08:00", hikeMin: 120, eve: true, start: null, driveMin: null, sun: { lat: 48, lon: 19 }, savedAt: "", offline: "ok", ...extra }) as SavedTrip;

describe("eveToCancel", () => {
  it("cancels the reminder of a plan deleted or moved on another device", () => {
    const before = [plan("sitno"), plan("krivan"), plan("babia-hora"), plan("kamzik", { eve: false })];
    const after = [plan("krivan", { date: "2027-01-10" }), plan("babia-hora")];
    expect(eveToCancel(before, after).sort()).toEqual(["krivan", "sitno"]);
  });

  it("leaves a plan alone when only its weather or offline copy changed", () => {
    expect(eveToCancel([plan("sitno")], [plan("sitno", { offline: "pending" })])).toEqual([]);
  });
});

describe("routesLeft", () => {
  it("keeps a route's offline copy while another plan of it stays (B37)", () => {
    expect(routesLeft(["sitno"], [plan("sitno", { key: "sitno--abc" })])).toEqual([]);
    expect(routesLeft(["sitno--abc", "krivan"], [plan("babia-hora")]).sort()).toEqual(["krivan", "sitno"]);
  });
});
