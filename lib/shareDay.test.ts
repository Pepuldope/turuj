import { describe, expect, it } from "vitest";
import { longDay, shareDay } from "@/lib/days";

describe("shareDay (report 38, J5)", () => {
  it("adds the year only when the day is more than two months away", () => {
    expect(shareDay("2026-12-12", "2026-12-11")).toBe(longDay("2026-12-12"));
    expect(shareDay("2027-05-14", "2026-12-11")).toBe(`${longDay("2027-05-14")} 2027`);
  });
});
