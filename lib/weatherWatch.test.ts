import { describe, expect, it } from "vitest";
import type { EveJob } from "@/lib/eve";
import type { WeatherForecast, WeatherStep } from "@/lib/weather";
import { zonedDate } from "@/lib/zoned";
import { MAX_ALERTS, WATCH_AHEAD_MS, alertMessage, checkWatch, dangersIn, newWatch, nextAwake, parseWatch } from "@/lib/weatherWatch";
import type { Watch } from "@/lib/weatherWatch";

// Saturday 9 Jan 2027, walk 9:00-15:00 Slovak time.
const FROM = zonedDate(2027, 1, 9, 9).getTime();
const TO = zonedDate(2027, 1, 9, 15).getTime();
const job: EveJob = { name: "Sitno", slug: "sitno", lang: "sk", lat: 48.4, lon: 18.87, from: FROM, to: TO, leave: FROM - 3600_000, closedUntil: [] };
const H = 3600_000;

function forecast(over: (h: number) => Partial<WeatherStep> = () => ({})): WeatherForecast {
  const steps: WeatherStep[] = [];
  for (let h = -48; h < 24; h++) steps.push({ t: new Date(FROM + h * H).toISOString(), hours: 1, temp: 5, wind: 3, rain: 0, symbol: "cloudy", ...over(h) });
  return { updated: "", steps };
}
const calm = forecast();
const storm = forecast((h) => (h === 5 ? { symbol: "rainandthunder", rain: 2 } : {}));
const windy = forecast((h) => (h === 2 ? { wind: 18 } : {}));
const stormAfterWalk = forecast((h) => (h === 8 ? { symbol: "rainandthunder" } : {}));

/** Friday 8 Jan at a Slovak hour. */
const friday = (h: number) => zonedDate(2027, 1, 8, h).getTime();
const watching = (over: Partial<Watch> = {}): Watch => ({ job, seen: [], quietFirst: false, sent: 0, lastAt: 0, ...over });

describe("which weather counts", () => {
  it("finds storms and strong wind in the hours of the walk only", () => {
    expect(dangersIn(calm, job)).toEqual([]);
    expect(dangersIn(storm, job)).toEqual(["thunder"]);
    expect(dangersIn(windy, job)).toEqual(["wind"]);
    expect(dangersIn(stormAfterWalk, job)).toEqual([]);
  });
});

describe("the watch", () => {
  it("starts three days before the walk, and at once when the plan is made inside that time", () => {
    const early = newWatch(job, FROM - 6 * 24 * H)!;
    expect(early.at).toBe(FROM - WATCH_AHEAD_MS);
    expect(early.watch.quietFirst).toBe(false);
    const late = newWatch(job, FROM - 24 * H)!;
    expect(late.at).toBe(FROM - 24 * H);
    expect(late.watch.quietFirst).toBe(true);
    expect(newWatch(job, FROM + 1)).toBeNull();
  });

  it("stays quiet about weather the trip page already showed", () => {
    const first = checkWatch({ ...watching(), seen: null, quietFirst: true }, storm, friday(10));
    expect(first.alert).toBeNull();
    expect(first.watch.seen).toEqual(["thunder"]);
    expect(checkWatch(first.watch, storm, friday(14)).alert).toBeNull();
  });

  it("writes once when a storm appears, and says it is a forecast", () => {
    const r = checkWatch(watching(), storm, friday(10));
    expect(r.alert?.title).toBe("Predpoveď sa zhoršila · Sitno");
    expect(r.alert?.body).toContain("Na výlet zajtra teraz hlásia búrky okolo 14:00.");
    expect(r.alert?.body).toContain("Predpoveď v horách nemusí sedieť presne");
    expect(r.alert?.body).not.toMatch(/bezpečn/);
    expect(r.alert?.url).toBe("/ulozene?otvorit=sitno");
    expect(r.watch.sent).toBe(1);
    expect(checkWatch(r.watch, storm, friday(17)).alert).toBeNull();
  });

  it("names a new danger later, but never more than twice and never two within six hours", () => {
    const one = checkWatch(watching(), windy, friday(8));
    expect(one.alert?.body).toContain("silný vietor do 18 m/s");
    const both = forecast((h) => (h === 2 ? { wind: 18 } : h === 5 ? { symbol: "rainandthunder" } : {}));
    expect(checkWatch(one.watch, both, friday(11)).alert).toBeNull();
    const two = checkWatch(one.watch, both, friday(15));
    expect(two.alert?.body).toContain("búrky");
    expect(two.watch.sent).toBe(MAX_ALERTS);
    expect(two.next).toBeNull();
  });

  it("waits for the morning instead of writing at night", () => {
    const night = checkWatch(watching(), storm, friday(23));
    expect(night.alert).toBeNull();
    expect(night.next).toBe(zonedDate(2027, 1, 9, 7).getTime());
    const morning = checkWatch(night.watch, storm, night.next!);
    expect(morning.alert?.body).toContain("Na výlet dnes");
  });

  it("forgets a storm that went away, so its return is news again", () => {
    const one = checkWatch(watching(), storm, friday(8));
    const gone = checkWatch(one.watch, calm, friday(11));
    expect(gone.watch.seen).toEqual([]);
    expect(checkWatch(gone.watch, storm, friday(15)).alert).not.toBeNull();
  });

  it("ends when the walk starts, and keeps going when MET does not answer", () => {
    expect(checkWatch(watching(), calm, FROM - 30 * 60_000).next).toBeNull();
    const noAnswer = checkWatch(watching(), null, friday(10));
    expect(noAnswer.alert).toBeNull();
    expect(noAnswer.next).toBeGreaterThan(friday(10));
  });

  it("never asks again after dark and before the walk's morning", () => {
    expect(nextAwake(friday(22))).toBe(zonedDate(2027, 1, 9, 7).getTime());
    expect(nextAwake(zonedDate(2027, 1, 9, 3).getTime())).toBe(zonedDate(2027, 1, 9, 7).getTime());
    expect(nextAwake(friday(12))).toBe(friday(12));
  });

  it("has an English text", () => {
    const m = alertMessage({ ...job, lang: "en" }, storm, ["thunder"], friday(10));
    expect(m.title).toBe("The forecast got worse · Sitno");
    expect(m.body).toContain("For the trip tomorrow, the forecast now shows thunderstorms around 14:00.");
    expect(m.url).toBe("/en/ulozene?otvorit=sitno");
  });

  it("reads back only well-formed watches", () => {
    expect(parseWatch("nonsense")).toBeNull();
    expect(parseWatch(JSON.stringify({ job: { from: "x" } }))).toBeNull();
    expect(parseWatch(JSON.stringify({ ...watching(), seen: ["thunder", "aliens"] }))?.seen).toEqual(["thunder"]);
  });
});
