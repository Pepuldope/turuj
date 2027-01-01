import { describe, expect, it } from "vitest";
import { activeClosures, closedLine, closurePeriod, closureRulesStale, closureSpan, isClosureActive } from "./closures";
import type { Closure } from "./types";

function closure(kind: Closure["kind"], starts_on: string, ends_on: string, id = "c1"): Closure {
  return {
    id,
    trail_id: "t1",
    kind,
    starts_on,
    ends_on,
    reason: "test",
    source_url: "https://example.sk",
    verified_on: "2026-01-01",
  };
}

describe("isClosureActive - jednorazova", () => {
  const c = closure("jednorazova", "2026-03-10", "2026-03-20");

  it("is active on both boundary days", () => {
    expect(isClosureActive(c, "2026-03-10")).toBe(true);
    expect(isClosureActive(c, "2026-03-20")).toBe(true);
  });

  it("is inactive the day before and after", () => {
    expect(isClosureActive(c, "2026-03-09")).toBe(false);
    expect(isClosureActive(c, "2026-03-21")).toBe(false);
  });

  it("compares the year, so the same dates next year are not closed", () => {
    expect(isClosureActive(c, "2027-03-15")).toBe(false);
  });

  it("handles a one-off closure spanning New Year", () => {
    const wrap = closure("jednorazova", "2026-12-20", "2027-01-10");
    expect(isClosureActive(wrap, "2026-12-31")).toBe(true);
    expect(isClosureActive(wrap, "2027-01-05")).toBe(true);
    expect(isClosureActive(wrap, "2026-06-01")).toBe(false);
  });
});

describe("isClosureActive - rocna", () => {
  it("repeats a range within one year every year", () => {
    const c = closure("rocna", "2020-04-01", "2020-04-30");
    expect(isClosureActive(c, "2026-04-01")).toBe(true);
    expect(isClosureActive(c, "2031-04-30")).toBe(true);
    expect(isClosureActive(c, "2026-03-31")).toBe(false);
    expect(isClosureActive(c, "2026-05-01")).toBe(false);
  });

  it("handles a range that wraps New Year (TANAP 1 Nov - 15 Jun)", () => {
    const c = closure("rocna", "2020-11-01", "2021-06-15");
    expect(isClosureActive(c, "2026-11-01")).toBe(true);
    expect(isClosureActive(c, "2026-12-31")).toBe(true);
    expect(isClosureActive(c, "2027-01-01")).toBe(true);
    expect(isClosureActive(c, "2027-06-15")).toBe(true);
    expect(isClosureActive(c, "2027-06-16")).toBe(false);
    expect(isClosureActive(c, "2026-10-31")).toBe(false);
    expect(isClosureActive(c, "2026-08-01")).toBe(false);
  });

  it("treats a single-day range as that one day", () => {
    const c = closure("rocna", "2020-07-04", "2020-07-04");
    expect(isClosureActive(c, "2026-07-04")).toBe(true);
    expect(isClosureActive(c, "2026-07-05")).toBe(false);
  });
});

describe("activeClosures", () => {
  it("keeps only the closures active on the given date", () => {
    const list = [
      closure("jednorazova", "2026-03-10", "2026-03-20", "a"),
      closure("rocna", "2020-11-01", "2021-06-15", "b"),
      closure("rocna", "2020-07-01", "2020-07-31", "c"),
    ];
    expect(activeClosures(list, "2026-03-15").map((c) => c.id)).toEqual(["a", "b"]);
    expect(activeClosures(list, "2026-07-15").map((c) => c.id)).toEqual(["c"]);
    expect(activeClosures(list, "2026-09-15")).toEqual([]);
  });
});

describe("stale closure rules (review A54)", () => {
  it("vouches for 13 months after the check, then not", () => {
    expect(closureRulesStale("2026-10-31", "2027-11-30")).toBe(false);
    expect(closureRulesStale("2026-10-31", "2027-12-01")).toBe(true);
    expect(closureRulesStale("2026-12-15", "2028-01-15")).toBe(false);
    expect(closureRulesStale("2026-12-15", "2028-01-16")).toBe(true);
  });
});

describe("closure with no end date (Čachtický hrad, report 37 L2)", () => {
  const c = { id: "hrad-x", trail_id: "", kind: "jednorazova" as const, starts_on: "2026-10-05", ends_on: "9999-12-31", reason: "", source_url: "", verified_on: "" };
  it("reads as until further notice and stays active", () => {
    expect(closurePeriod(c)).toBe("5. 10. 2026 do odvolania");
    expect(closureSpan(c, "en")).toBe("from 5 Oct 2026 until further notice");
    expect(isClosureActive(c, "2027-06-01")).toBe(true);
    expect(isClosureActive(c, "2026-10-04")).toBe(false);
  });
});

describe("closed line on home cards (Peter 31 Dec 2026: not just 'tomorrow')", () => {
  const winter = closure("rocna", "2026-11-01", "2027-06-15");
  it("closed now: names the day it opens again", () => {
    expect(closedLine([winter], "2027-01-01", "2026-12-31")).toBe("Momentálne uzavretý · otvára sa 16.\u00a06.");
    expect(closedLine([winter], "2027-01-02", "2027-01-01")).toBe("Momentálne uzavretý · otvára sa 16.\u00a06.");
    expect(closedLine([winter], "2027-01-02", "2027-01-01", "en")).toBe("Currently closed · opens 16 Jun");
  });
  it("short form for the list card's one-line pill", () => {
    expect(closedLine([winter], "2027-01-02", "2027-01-01", "sk", true)).toBe("Uzavretý · otvára sa 16.\u00a06.");
  });
  it("never names a day of the week", () => {
    expect(closedLine([winter], "2027-01-02", "2027-01-01")).not.toMatch(/[Zz]ajtra|[Dd]nes/);
  });
  it("closures that follow each other: opens after the last one", () => {
    const a = closure("jednorazova", "2027-01-01", "2027-01-10", "a");
    const b = closure("jednorazova", "2027-01-11", "2027-02-20", "b");
    expect(closedLine([a, b], "2027-01-05", "2027-01-04")).toBe("Momentálne uzavretý · otvára sa 21.\u00a02.");
  });
  it("no end: do odvolania", () => {
    expect(closedLine([closure("jednorazova", "2026-05-01", "9999-12-31")], "2027-01-02", "2027-01-01")).toBe("Uzavretý do odvolania");
  });
  it("open today but closed on the list's day: from-to dates", () => {
    expect(closedLine([winter], "2026-11-01", "2026-10-31")).toBe("Uzavretý 1. 11.–15. 6.");
  });
  it("open that day: no line", () => {
    expect(closedLine([winter], "2026-07-01", "2026-06-30")).toBeNull();
  });
});
