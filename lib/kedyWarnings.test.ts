import { describe, expect, it } from "vitest";
import { planDay } from "@/lib/dayPlan";
import { stepWarnings, wetText } from "@/lib/kedyWarnings";
import type { WarningInput } from "@/lib/kedyWarnings";
import type { WeatherForecast } from "@/lib/weather";
import { zonedDate } from "@/lib/zoned";

// The "Kedy" step's warnings (outside review A11): each case the step can show, on plain data.

const TATRY = { lat: 49.1, lon: 20.2 };
const at = (day: number, h: number, m = 0) => zonedDate(2026, 11, day, h, m);

/** Hourly forecast 12-17 Nov 2026, each hour from `step`. */
const forecastOf = (step: (day: number, h: number) => { temp: number; rain: number; symbol: string; wind?: number }): WeatherForecast => ({
  updated: "",
  steps: Array.from({ length: 24 * 5 }, (_, i) => {
    const day = 12 + Math.floor(i / 24);
    const h = i % 24;
    const s = step(day, h);
    return { t: at(day, h).toISOString(), temp: s.temp, wind: s.wind ?? 2, rain: s.rain, hours: 1, symbol: s.symbol };
  }),
});

const dry = forecastOf(() => ({ temp: 8, rain: 0, symbol: "partlycloudy_day" }));
const wet = forecastOf((day, h) => (day === 13 && h >= 10 && h < 12 ? { temp: 8, rain: 0.8, symbol: "rain" } : { temp: 8, rain: 0, symbol: "partlycloudy_day" }));
const stormy = forecastOf((day, h) => (day === 13 && h >= 10 && h < 12 ? { temp: 14, rain: 3, symbol: "heavyrainandthunder" } : { temp: 8, rain: 0, symbol: "partlycloudy_day" }));
const frozen = forecastOf(() => ({ temp: -6, rain: 0, symbol: "clearsky_day" }));

/** A walk with no ride, starting at `start` on 13 Nov 2026 (sunrise about 6:50, sunset about 16:05). */
const planAt = (start: string, hikeMin = 240) => {
  const p = planDay({ date: "2026-11-13", start, driveMin: null, hikeMin, location: TATRY });
  if (!p) throw new Error("no plan");
  return p;
};

const input = (over: Partial<WarningInput> = {}): WarningInput => ({
  plan: planAt("09:00"),
  loading: false,
  weather: { below: dry, above: null, loading: false },
  transit: false,
  lateText: null,
  latestPassed: false,
  tooLong: false,
  tanapLate: null,
  ...over,
});

const keys = (p: WarningInput) => stepWarnings(p, "sk", null).map((w) => w.key);

describe("stepWarnings", () => {
  it("says nothing on a dry day inside daylight", () => {
    expect(keys(input())).toEqual([]);
  });

  it("says nothing while the plan or the forecast is loading", () => {
    expect(stepWarnings(input({ loading: true, weather: { below: wet, above: null, loading: false } }), "sk", null)).toEqual([]);
    expect(stepWarnings(input({ plan: null }), "sk", null)).toEqual([]);
    expect(keys(input({ weather: { below: wet, above: null, loading: true } }))).toEqual([]);
  });

  it("asks for a headlamp before sunrise and offers the first start after it", () => {
    const w = stepWarnings(input({ plan: planAt("05:30") }), "sk", null);
    const dark = w.find((x) => x.key === "dark");
    expect(dark?.text).toContain("čelovku");
    expect(dark?.fix).toMatchObject({ kind: "time", way: "after" });
    // On the 5 minutes, and not before sunrise.
    const start = (dark!.fix as { start: string }).start;
    expect(Number(start.slice(3)) % 5).toBe(0);
    expect(start >= "06:45" && start <= "07:05").toBe(true);
  });

  it("offers the latest start for a late walk, and nothing once it has passed or the walk is too long", () => {
    const late = input({ plan: planAt("13:30"), lateText: (t) => `Vyrazte najneskôr o ${t}.` });
    const w = stepWarnings(late, "sk", null).find((x) => x.key === "late");
    expect(w?.text).toMatch(/^Vyrazte najneskôr o \d/);
    expect(w?.fix).toMatchObject({ kind: "time", way: "until" });
    expect(stepWarnings({ ...late, latestPassed: true }, "sk", null).find((x) => x.key === "late")?.fix).toBeNull();
    expect(stepWarnings({ ...late, tooLong: true }, "sk", null).find((x) => x.key === "late")?.fix).toBeNull();
  });

  it("states the TANAP daylight rule both ways", () => {
    const late = stepWarnings(input({ plan: planAt("13:30"), tanapLate: "late" }), "sk", null).find((x) => x.key === "tanap");
    expect(late?.text).toContain("Vyrazte skôr");
    expect(late?.fix).toMatchObject({ way: "until" });
    const early = stepWarnings(input({ plan: planAt("05:30"), tanapLate: "early" }), "sk", null).find((x) => x.key === "tanap");
    expect(early?.text).toContain("až po východe");
    expect(early?.fix).toMatchObject({ way: "after" });
  });

  it("warns of rain on the walk, with no rain line when a storm comes too", () => {
    const rain = stepWarnings(input({ weather: { below: wet, above: null, loading: false } }), "sk", null);
    expect(rain.map((w) => w.key)).toContain("wet");
    expect(rain.find((w) => w.key === "wet")?.text).toContain("nepremokavú bundu");
    const storm = stepWarnings(input({ weather: { below: stormy, above: null, loading: false } }), "sk", null);
    expect(storm.map((w) => w.key)).not.toContain("wet");
    expect(storm.some((w) => w.tone === "danger")).toBe(true);
  });

  it("offers the best dry day when no drier time the same day exists", () => {
    const dayFix = { kind: "day" as const, date: "2026-11-14", start: "09:00" };
    const w = stepWarnings(input({ weather: { below: wet, above: null, loading: false } }), "sk", [], dayFix).find((x) => x.key === "wet");
    expect(w?.fix).toEqual(dayFix);
  });

  it("calls frost at every start of the day stuck, with no time to set", () => {
    const w = stepWarnings(input({ weather: { below: frozen, above: null, loading: false } }), "sk", null);
    const frost = w.find((x) => x.key === "frost-all-day");
    expect(frost?.stuck).toBe(true);
    expect(frost?.fix).toBeNull();
  });

  it("speaks English on /en", () => {
    const w = stepWarnings(input({ plan: planAt("05:30") }), "en", null).find((x) => x.key === "dark");
    expect(w?.text).not.toContain("čelovku");
  });
});

describe("wetText", () => {
  it("names the kind of rain and never breaks the time span", () => {
    expect(wetText({ when: "10:00–12:00", mmPerHour: 0.8, snow: false, sleet: false } as never, "sk")).toBe(
      "Môže pršať 10:00⁠–⁠12:00 (mierne, do 0,8 mm/h). Vezmite si nepremokavú bundu.",
    );
    expect(wetText({ when: "10:00–12:00", mmPerHour: 0.05, snow: true, sleet: false } as never, "sk")).toMatch(/^Môže snežiť 10:00/);
  });
});
