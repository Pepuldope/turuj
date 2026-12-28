import { describe, expect, it } from "vitest";
import { addDay, earlierUse, lifetimeTotals, parseTally, slovakDay } from "@/lib/lifetimeVisits";
import { countedDetail } from "@/lib/eventCounts";

describe("lifetime visit days", () => {
  it("counts the first day, with 'before' only for a browser that used Túruj already", () => {
    expect(addDay(null, "2026-12-28")).toEqual({ tally: { last: "2026-12-28", days: 1, months: 1 }, marks: ["1"] });
    expect(addDay(null, "2026-12-28", true).marks).toEqual(["1", "before"]);
  });

  it("sends nothing on a second visit the same day", () => {
    const first = addDay(null, "2026-12-28").tally;
    const again = addDay(first, "2026-12-28");
    expect(again.tally).toBe(first);
    expect(again.marks).toEqual([]);
  });

  it("reaches each day and month mark once", () => {
    let t = addDay(null, "2026-12-28").tally;
    const sent: string[] = [];
    const days = ["2026-12-29", "2026-12-30", "2027-01-02", "2027-01-03", "2027-01-05", "2027-02-01"];
    for (const d of days) {
      const r = addDay(t, d);
      t = r.tally;
      sent.push(...r.marks);
    }
    expect(t).toEqual({ last: "2027-02-01", days: 7, months: 3 });
    expect(sent).toEqual(["2", "3", "4", "m2", "5", "m3"]);
  });

  it("ignores a clock that went backwards and a broken tally", () => {
    const t = { last: "2027-01-05", days: 4, months: 2 };
    expect(addDay(t, "2027-01-04").marks).toEqual([]);
    expect(parseTally("nonsense")).toBeNull();
    expect(parseTally(JSON.stringify({ last: "x", days: 1, months: 1 }))).toBeNull();
    expect(parseTally(JSON.stringify(t))).toEqual(t);
  });

  it("uses the Slovak date, not the machine's", () => {
    // 23:30 UTC on 31 Dec is already New Year in Slovakia.
    expect(slovakDay(Date.UTC(2026, 11, 31, 23, 30))).toBe("2027-01-01");
  });

  it("knows earlier use from saved Túruj data", () => {
    const store = (keys: string[]) => ({ getItem: (k: string) => (keys.includes(k) ? "x" : null) });
    expect(earlierUse(store(["turuj-saved-trips"]))).toBe(true);
    expect(earlierUse(store(["turuj-trail"]))).toBe(false);
  });

  it("sums the months into all-time totals", () => {
    const totals = lifetimeTotals([{ "1": 10, "2": 4, before: 3 }, { "1": 5, "2": 3, "4": 1, m2: 2 }]);
    expect(totals.people).toBe(15);
    expect(totals.before).toBe(3);
    expect(totals.days[2]).toBe(7);
    expect(totals.days[4]).toBe(1);
    expect(totals.months[2]).toBe(2);
  });

  it("the server counts only the known marks", () => {
    expect(countedDetail("visit_days", "10")).toBe("10");
    expect(countedDetail("visit_days", "m2")).toBe("m2");
    expect(countedDetail("visit_days", "7")).toBeNull();
  });
});
