import { afterEach, describe, expect, it, vi } from "vitest";
import { planDay, SAFE_MARGIN_MIN } from "@/lib/dayPlan";
import type { SavedTrip } from "@/lib/savedTrips";
import { resetWidgetFeed, sendWidgetFeed, widgetFeed, WIDGET_TRIPS } from "@/lib/widgetFeed";
import { clock, zonedDate } from "@/lib/zoned";

// What the page hands the iPhone app for its Home Screen widget (ios/TurujWidgets).

const SITNO = { lat: 48.4, lon: 18.88 };
const trip = (slug: string, extra: Partial<SavedTrip> = {}): SavedTrip => ({
  slug,
  name: slug[0].toUpperCase() + slug.slice(1),
  date: "2026-12-27",
  time: "07:30",
  start: { lat: 48.3, lon: 18.9, label: "Banská Štiavnica" },
  driveMin: 30,
  hikeMin: 240,
  sun: SITNO,
  savedAt: "2026-12-20T10:00:00.000Z",
  offline: "ok",
  ...extra,
});
// 22 Dec 2026, 18:00 in Slovakia.
const NOW = zonedDate(2026, 12, 22, 18, 0);

afterEach(() => {
  vi.unstubAllGlobals();
  resetWidgetFeed();
});

describe("widgetFeed", () => {
  it("lists the plans still ahead, nearest day and earliest start first", () => {
    const feed = widgetFeed(
      [trip("sitno", { date: "2026-12-28" }), trip("vtacnik", { date: "2026-12-27", time: "09:00" }), trip("klak", { date: "2026-12-27", time: "07:00" })],
      "sk",
      NOW
    );
    expect(feed.trips.map((t) => t.key)).toEqual(["klak", "vtacnik", "sitno"]);
  });

  it("keeps today's plan all day, and drops past and done ones", () => {
    const feed = widgetFeed(
      [trip("dnes", { date: "2026-12-22", time: "06:00" }), trip("vcera", { date: "2026-12-21" }), trip("hotovo", { doneAt: "2026-12-22T15:00:00Z" })],
      "sk",
      NOW
    );
    expect(feed.trips.map((t) => t.key)).toEqual(["dnes"]);
  });

  it("sends at most WIDGET_TRIPS plans", () => {
    const many = Array.from({ length: 10 }, (_, i) => trip(`t${i}`, { date: `2026-12-${23 + (i % 5)}` }));
    expect(widgetFeed(many, "sk", NOW).trips).toHaveLength(WIDGET_TRIPS);
  });

  it("gives Slovak wall-clock times and keeps the safety margin before sunset", () => {
    const [t] = widgetFeed([trip("sitno")], "sk", NOW).trips;
    const plan = planDay({ date: "2026-12-27", start: "07:30", driveMin: 30, hikeMin: 240, location: SITNO })!;
    expect(t.leave).toBe("07:30");
    expect(t.ride).toBe(true);
    expect(t.sunset).toBe(clock(plan.sunset));
    expect(t.offBy).toBe(clock(plan.sunset.getTime() - SAFE_MARGIN_MIN * 60_000));
    expect(t.weekday).toBe("nedeľa");
    expect(t.day).toBe("27. 12.");
  });

  it("starts the day at the train's departure when the plan has real train times", () => {
    const [t] = widgetFeed([trip("sitno", { transit: true, fixed: { there: { leave: 6 * 60 + 5, arrive: 7 * 60 + 40 }, back: null } as SavedTrip["fixed"] })], "sk", NOW).trips;
    expect(t.leave).toBe("06:05");
  });

  it("says the walk's start, not leaving home, without a ride", () => {
    expect(widgetFeed([trip("sitno", { driveMin: null })], "sk", NOW).trips[0].ride).toBe(false);
  });

  it("opens the plan in Moje výlety, on the English site in English", () => {
    const sk = widgetFeed([trip("sitno", { key: "sitno--abc" })], "sk", NOW).trips[0];
    expect(sk.url).toBe("/ulozene?otvorit=sitno--abc");
    const en = widgetFeed([trip("sitno")], "en", NOW);
    expect(en.lang).toBe("en");
    expect(en.trips[0].url).toBe("/en/ulozene?otvorit=sitno");
    expect(en.trips[0].weekday).toBe("Sunday");
  });

  it("puts no start place or other personal detail in what it sends", () => {
    const json = JSON.stringify(widgetFeed([trip("sitno")], "sk", NOW));
    expect(json).not.toContain("Banská Štiavnica");
    expect(json).not.toContain("48.3");
  });
});

describe("sendWidgetFeed", () => {
  const feed = widgetFeed([trip("sitno")], "sk", NOW);
  const app = (features: string[], call = vi.fn(async () => true)) => ({ platform: "ios" as const, version: "1.1", api: 2, features, call });

  it("sends nothing to an app build without the widget (1.0)", async () => {
    const a = app(["reminders"]);
    expect(await sendWidgetFeed(a, feed)).toBe(false);
    expect(a.call).not.toHaveBeenCalled();
    expect(await sendWidgetFeed(null, feed)).toBe(false);
  });

  it("sends once, and again only when something changed", async () => {
    const a = app(["reminders", "widget"]);
    expect(await sendWidgetFeed(a, feed)).toBe(true);
    expect(a.call).toHaveBeenCalledWith("widget.set", feed);
    expect(await sendWidgetFeed(a, feed)).toBe(false);
    expect(await sendWidgetFeed(a, { ...feed, trips: [] })).toBe(true);
    expect(a.call).toHaveBeenCalledTimes(2);
  });

  it("tries again next time when the app did not answer", async () => {
    const a = app(["widget"], vi.fn(async () => Promise.reject(new Error("no"))));
    expect(await sendWidgetFeed(a, feed)).toBe(false);
    expect(await sendWidgetFeed(a, feed)).toBe(false);
    expect(a.call).toHaveBeenCalledTimes(2);
  });
});
