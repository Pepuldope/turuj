import { describe, expect, it } from "vitest";
import { dayToGiveBack, defaultDay, defaultDeparture, homeDayFix, timeGone } from "./tripSettings";
import { zonedDate } from "@/lib/zoned";
// Slovak wall-clock dates whatever the machine's zone (outside review A37); months counted from 0 like Date.
const sk = (y: number, m: number, d: number, h = 0, mi = 0) => zonedDate(y, m + 1, d, h, mi);


describe("defaultDeparture", () => {
  it("leaves soon during the day", () => {
    expect(defaultDeparture(sk(2026, 9, 12, 9, 5))).toEqual({ date: "2026-10-12", time: "09:15" });
  });

  it("plans the morning, not the middle of the night", () => {
    expect(defaultDeparture(sk(2026, 9, 12, 0, 10))).toEqual({ date: "2026-10-12", time: "08:00" });
  });

  it("moves to tomorrow when it's late", () => {
    expect(defaultDeparture(sk(2026, 9, 12, 16, 0))).toEqual({ date: "2026-10-13", time: "08:00" });
  });
});

describe("defaultDay", () => {
  it("is tomorrow during the day", () => {
    expect(defaultDay(sk(2026, 9, 14, 9, 30))).toBe("2026-10-15");
  });

  it("is tomorrow after midnight too", () => {
    expect(defaultDay(sk(2026, 9, 15, 0, 30))).toBe("2026-10-16");
  });

  it("crosses the month", () => {
    expect(defaultDay(sk(2026, 9, 31, 12, 0))).toBe("2026-11-01");
  });
});

describe("timeGone", () => {
  const now = sk(2026, 9, 12, 10, 30);
  it("keeps a picked time on another day", () => {
    expect(timeGone("2026-10-13", "07:00", now)).toBe(false);
  });
  it("drops a time already past today", () => {
    expect(timeGone("2026-10-12", "09:00", now)).toBe(true);
    expect(timeGone("2026-10-12", "11:00", now)).toBe(false);
  });
});

describe("dayToGiveBack", () => {
  // Thursday 26 Nov 2026, 17:40 in Slovakia.
  const now = new Date("2026-11-26T16:40:00Z");

  it("gives back the day and time the lists had before the plan was opened", () => {
    expect(dayToGiveBack({ date: "2026-11-27", time: null }, now)).toEqual({ date: "2026-11-27", time: null });
    expect(dayToGiveBack({ date: "2026-11-28", time: "09:15" }, now)).toEqual({ date: "2026-11-28", time: "09:15" });
  });

  it("goes to the default day when there was none, or when that day has passed", () => {
    expect(dayToGiveBack({ date: null, time: null }, now)).toEqual({ date: "2026-11-27", time: null });
    expect(dayToGiveBack({ date: "2026-11-25", time: "08:00" }, now)).toEqual({ date: "2026-11-27", time: null });
  });

  it("drops a departure that has gone by today", () => {
    expect(dayToGiveBack({ date: "2026-11-26", time: "09:00" }, now)).toEqual({ date: "2026-11-26", time: null });
    expect(dayToGiveBack({ date: "2026-11-26", time: "19:00" }, now)).toEqual({ date: "2026-11-26", time: "19:00" });
  });
});

describe("homeDayFix: the home list opens on Zajtra (Peter, 11 Dec 2026)", () => {
  const now = new Date("2026-12-11T10:00:00Z");
  it("leaves tomorrow alone", () => {
    expect(homeDayFix("2026-12-12", null, now)).toBeNull();
  });
  it("puts back tomorrow when today or a far day came from a trip page", () => {
    expect(homeDayFix("2026-12-11", null, now)).toBe("2026-12-12");
    expect(homeDayFix("2027-06-12", "2026-12-13", now)).toBe("2026-12-12");
    expect(homeDayFix(null, null, now)).toBe("2026-12-12");
  });
  it("keeps a day picked on the home page itself, unless it has passed", () => {
    expect(homeDayFix("2026-12-11", "2026-12-11", now)).toBeNull();
    expect(homeDayFix("2026-12-19", "2026-12-19", now)).toBeNull();
    expect(homeDayFix("2026-12-10", "2026-12-10", now)).toBe("2026-12-12");
  });
});
