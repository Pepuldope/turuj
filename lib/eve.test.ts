import { describe, expect, it } from "vitest";
import { closedUntilFor, eveAtFor, eveHourOf, eveJobFor, eveMessage, eveWanted } from "./eve";
import type { EveJob } from "./eve";
import type { WeatherForecast } from "./weather";
import { clock, zonedDate } from "./zoned";

const from = zonedDate(2026, 11, 8, 8, 0).getTime();
const to = zonedDate(2026, 11, 8, 14, 0).getTime();
const job: EveJob = { name: "Sitno", slug: "sitno", lang: "sk", lat: 48.4, lon: 18.9, from, to, leave: zonedDate(2026, 11, 8, 9, 30).getTime(), closedUntil: [] };

const forecast = (symbol: string, temp = 12): WeatherForecast => ({
  updated: "",
  steps: Array.from({ length: 8 }, (_, i) => ({ t: new Date(from - 3600_000 + i * 3600_000).toISOString(), temp, wind: 3, rain: 0, hours: 1, symbol })),
});

describe("evening reminder timing", () => {
  it("is 19:00 Slovak time the evening before", () => {
    const at = eveAtFor("2026-11-08")!;
    expect(clock(at)).toBe("19:00");
    expect(new Date(at).toISOString()).toBe("2026-11-07T18:00:00.000Z");
    expect(clock(eveAtFor("2026-07-08")!)).toBe("19:00");
    expect(eveAtFor("nonsense")).toBeNull();
  });

  it("is wanted for tomorrow before 19:00, not after, not today, not beyond 8 days", () => {
    const day = (h: number, d = 7) => zonedDate(2026, 11, d, h, 0).getTime();
    expect(eveWanted("2026-11-08", day(10))).toBe(eveAtFor("2026-11-08"));
    expect(eveWanted("2026-11-08", day(19, 7) + 60_000)).toBeNull();
    expect(eveWanted("2026-11-08", day(10, 8))).toBeNull();
    expect(eveWanted("2026-11-15", day(10))).not.toBeNull();
    expect(eveWanted("2026-11-17", day(10))).toBeNull();
  });

  it("takes the hour picked on /nastavenia, evenings only", () => {
    expect(clock(eveAtFor("2026-11-08", 21)!)).toBe("21:00");
    expect(clock(eveAtFor("2026-11-08", 18)!)).toBe("18:00");
    expect(clock(eveAtFor("2026-11-08", 7)!)).toBe("19:00");
    expect(eveHourOf("20")).toBe(20);
    expect(eveHourOf(20.5)).toBe(19);
    expect(eveHourOf(undefined)).toBe(19);
    const day = (h: number, m = 0) => zonedDate(2026, 11, 7, h, m).getTime();
    expect(eveWanted("2026-11-08", day(20, 30), undefined, 21)).toBe(eveAtFor("2026-11-08", 21));
    expect(eveWanted("2026-11-08", day(20, 30), undefined, 20)).toBeNull();
  });
});

describe("evening reminder text", () => {
  it("names the trip, the weather and the leave-by time", () => {
    const m = eveMessage(job, forecast("partlycloudy_day"));
    expect(m.title).toBe("Pripravte sa na zajtrajší výlet");
    expect(m.body.startsWith("Sitno. ")).toBe(true);
    expect(m.body).toContain("Polojasno, 12 °C.");
    expect(m.body).toContain("Vyrazte najneskôr o 9:30.");
    expect(m.url).toBe("/ulozene?otvorit=sitno");
    expect(m.body).not.toMatch(/!|otvoren/i);
  });

  it("warns about a storm with its time and offers another trip", () => {
    const f = forecast("clearsky_day");
    f.steps[5].symbol = "heavyrainandthunder";
    const m = eveMessage(job, f);
    expect(m.body).toContain("búrky okolo 12:00");
    expect(m.body).toContain("Ak bude pršať, pozrite si iný výlet v okolí.");
  });

  it("states a known closure with its end date, and says nothing about closures without data", () => {
    expect(eveMessage({ ...job, closedUntil: ["2026-11-30"] }, null).body).toContain("Pozor: trasa je zatvorená do 30. 11. 2026.");
    // Until further notice is stored as 9999-12-31 (review, Dec 2026).
    expect(eveMessage({ ...job, closedUntil: ["9999-12-31"] }, null).body).toContain("Pozor: trasa je zatvorená do odvolania.");
    expect(eveMessage({ ...job, lang: "en", closedUntil: ["9999-12-31"] }, null).body).toContain("until further notice");
    expect(eveMessage(job, forecast("fair_day")).body).not.toMatch(/zatvoren|otvoren/);
  });

  it("leaves out what it does not know", () => {
    const m = eveMessage({ ...job, leave: null }, null);
    expect(m.body).toBe("Sitno. Pozrite si plán a počasie na stránke výletu.");
  });

  it("speaks English under /en", () => {
    const m = eveMessage({ ...job, lang: "en" }, forecast("fair_day"));
    expect(m.title).toBe("Get ready for tomorrow's trip");
    expect(m.url).toBe("/en/ulozene?otvorit=sitno");
    expect(m.body).toContain("Leave by 9:30 at the latest.");
  });
});

describe("closures covering the day", () => {
  it("keeps only rules that cover it", () => {
    const rules = [
      { starts_on: "2026-11-01", ends_on: "2027-05-31" },
      { starts_on: "2026-06-01", ends_on: "2026-06-30" },
    ];
    expect(closedUntilFor("2026-11-08", rules)).toEqual(["2027-05-31"]);
  });
  it("judges a yearly rule by month and day, in any year (review A21)", () => {
    const tanap = [{ kind: "rocna" as const, starts_on: "2026-11-01", ends_on: "2027-05-31" }];
    expect(closedUntilFor("2027-11-08", tanap)).toEqual(["2028-05-31"]);
    expect(closedUntilFor("2028-03-01", tanap)).toEqual(["2028-05-31"]);
    expect(closedUntilFor("2028-07-01", tanap)).toEqual([]);
    const once = [{ kind: "jednorazova" as const, starts_on: "2026-11-01", ends_on: "2026-11-30" }];
    expect(closedUntilFor("2027-11-08", once)).toEqual([]);
  });
});

describe("the evening reminder's leave-by time (review A22)", () => {
  const trip = { name: "Kriváň", slug: "krivan", date: "2026-12-12" };
  const sun = { lat: 49.16, lon: 19.99 };
  const at = (h: number, m: number) => zonedDate(2026, 12, 12, h, m);
  const base = { hikeStart: at(9, 0), hikeEnd: at(14, 0), sunrise: at(7, 30), segments: [{ start: at(8, 0) }] };
  it("is rounded down to 5 minutes, like the trip page", () => {
    expect(eveJobFor(trip, { ...base, latestStart: at(9, 58) }, sun, "sk", [])?.leave).toBe(at(9, 55).getTime());
  });
  it("is left out when the page calls the walk too long for the day", () => {
    // Leaving at 6:55 puts the walk's start (an hour later) before sunrise.
    expect(eveJobFor(trip, { ...base, latestStart: at(6, 0) }, sun, "sk", [])?.leave).toBeNull();
    expect(eveJobFor(trip, { ...base, latestStart: at(4, 30), segments: [{ start: at(9, 0) }] }, sun, "sk", [])?.leave).toBeNull();
  });
});
