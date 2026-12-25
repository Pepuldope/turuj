import { describe, expect, it } from "vitest";
import { closedRuleIds, unmappedTrailRules, crossedRules } from "@/lib/customClosures";
import { getClosureRules } from "@/lib/trips";

// Custom routes never use a closed stretch (outside review, Dec 2026): which rules close their stretches.
describe("custom route closures", () => {
  const winter = { id: "tanap", kind: "rocna" as const, starts_on: "2026-11-01", ends_on: "2027-05-31", verified_on: "2026-10-31" };
  const spring = { id: "nest", kind: "rocna" as const, starts_on: "2026-03-01", ends_on: "2026-06-30", verified_on: "2026-10-31" };
  const old = { id: "old", kind: "jednorazova" as const, starts_on: "2020-01-01", ends_on: "2020-02-01", verified_on: "2024-01-01" };
  const at = (iso: string) => new Date(`${iso}T10:00:00Z`);
  it("closes the rules in force today", () => {
    expect(closedRuleIds([winter, spring], at("2026-12-24"))).toEqual(["tanap"]);
  });
  it("closes a rule that starts within 30 days", () => {
    expect(closedRuleIds([spring], at("2026-02-10"))).toEqual(["nest"]);
  });
  it("treats rules not checked for 13 months as closed", () => {
    expect(closedRuleIds([old], at("2026-12-24"))).toEqual(["old"]);
  });
  it("opens a rule once it is over", () => {
    expect(closedRuleIds([winter], at("2026-07-15"))).toEqual([]);
  });
  it("a whole-valley trail closure with no mapped stretches shuts the place's custom routes (Juráňova dolina)", () => {
    const shut = unmappedTrailRules(["tanap-juranova-dolina", "ssj-harmanecka", "hrad-spissky-zima"], getClosureRules());
    // A cave or castle shut for the season does not count.
    expect(shut.map((r) => r.id)).toEqual(["tanap-juranova-dolina"]);
    expect(closedRuleIds(shut, new Date("2026-12-24T09:00:00Z"))).toEqual(["tanap-juranova-dolina"]);
    expect(closedRuleIds(shut, new Date("2027-07-01T09:00:00Z"))).toEqual([]);
  });
});

describe("crossedRules (review, Dec 2026)", () => {
  // Two edges: 0 along y = 0 from x 0 to 200 (rule "a"), 1 along y = 500 (rule "b").
  const raw = { nodes: [[0, 0], [200, 0], [0, 500], [200, 500]], edges: [[0, 1, 200, 0, [100, 0], 1], [2, 3, 200, 0, [], 0]], closures: { a: [0], b: [1] } };
  it("names the rules whose stretch the walk follows, whatever their dates", () => {
    const line: [number, number][] = [[0, 2], [60, 3], [120, 2], [190, 1], [200, 100], [200, 300]];
    expect(crossedRules(raw, line)).toEqual(["a"]);
  });
  it("not a rule the walk only crosses at one point", () => {
    expect(crossedRules(raw, [[100, 480], [100, 500], [100, 520]])).toEqual([]);
  });
  it("nothing without closures in the map", () => {
    expect(crossedRules({ nodes: [], edges: [] }, [[0, 0]])).toEqual([]);
  });
});
