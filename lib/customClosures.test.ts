import { describe, expect, it } from "vitest";
import { closedRuleIds } from "@/components/CustomRoute";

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
});
