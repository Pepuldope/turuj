import { wallClock } from "@/lib/zoned";

// "How many days has this person ever come to Túruj?" (Peter 28 Dec 2026). The server's visit days
// (lib/visitDays.ts) start again every month by design, so they can't say it. Instead the browser keeps
// its own small tally and, the first time it reaches 1, 2, 3, 4, 5, 10, … days or 2, 3, 6, 12 months,
// adds one to a plain counter on the server (event visit_days, lib/eventCounts.ts). Each browser reaches
// each mark once, so the counters summed over all months are all-time totals of people, with no
// number, hash or anything else that ties a visit to a person ever leaving the device.

/** Where the tally lives on the device. Listed on /sukromie. */
export const LIFETIME_KEY = "turuj-days";

export interface Tally {
  /** The last counted day, YYYY-MM-DD in Slovak time. */
  last: string;
  /** Different days counted on this device. */
  days: number;
  /** Different calendar months counted on this device. */
  months: number;
}

/** The marks counted once per browser: days ever, and months ever ("m2" = came back in a second month). */
export const DAY_MARKS = [1, 2, 3, 4, 5, 10, 20, 50, 100] as const;
export const MONTH_MARKS = [2, 3, 6, 12] as const;
/** "before": the first count on a browser that already used Túruj before the tally began (28 Dec 2026). */
export const LIFETIME_DETAILS: readonly string[] = [...DAY_MARKS.map(String), ...MONTH_MARKS.map((m) => `m${m}`), "before"];

/** YYYY-MM-DD in Slovak time. */
export function slovakDay(at: Date | number): string {
  const w = wallClock(at);
  return `${w.y}-${String(w.mo).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
}

/** The stored tally, or null when there is none or it is not ours. */
export function parseTally(raw: string | null): Tally | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as Partial<Tally>;
    if (typeof t.last !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(t.last)) return null;
    if (!Number.isInteger(t.days) || !Number.isInteger(t.months) || t.days! < 1 || t.months! < 1) return null;
    return { last: t.last, days: t.days!, months: t.months! };
  } catch {
    return null;
  }
}

/**
 * Today's visit added to the tally. `marks` are the counters to send: empty on a second visit the same
 * day, and on a day that reaches no new mark. `usedBefore`: the browser already kept other Túruj data
 * when it got its first tally (only asked when there is no tally yet).
 */
export function addDay(prev: Tally | null, today: string, usedBefore = false): { tally: Tally; marks: string[] } {
  if (prev && prev.last >= today) return { tally: prev, marks: [] };
  if (!prev) return { tally: { last: today, days: 1, months: 1 }, marks: usedBefore ? ["1", "before"] : ["1"] };
  const tally = { last: today, days: prev.days + 1, months: prev.months + (prev.last.slice(0, 7) === today.slice(0, 7) ? 0 : 1) };
  const marks: string[] = [];
  if ((DAY_MARKS as readonly number[]).includes(tally.days)) marks.push(String(tally.days));
  if (tally.months > prev.months && (MONTH_MARKS as readonly number[]).includes(tally.months)) marks.push(`m${tally.months}`);
  return { tally, marks };
}

/** Keys that show this browser used Túruj before the tally began (saved trips, a start, trip settings, language). */
const EARLIER_KEYS = ["turuj-saved-trips", "turuj-visits", "turuj-start", "turuj-travel", "turuj-trip-v3", "turuj-lang", "turuj-reviewer"];

/**
 * Whether this browser already holds Túruj data. Read when the page first runs, before this visit
 * could store anything of its own.
 */
export function earlierUse(storage: Pick<Storage, "getItem">): boolean {
  return EARLIER_KEYS.some((k) => storage.getItem(k) !== null);
}

/** One row of the all-time table: each mark summed over every month. */
export interface LifetimeTotals {
  /** Browsers counted at least once since the tally began. */
  people: number;
  /** Of those, browsers that already used Túruj before. */
  before: number;
  /** Browsers that reached at least N days, by N. */
  days: Record<number, number>;
  /** Browsers that came in at least N different calendar months, by N. */
  months: Record<number, number>;
}

/** The visit_days counters of every month summed into all-time totals. */
export function lifetimeTotals(perMonth: readonly Record<string, number>[]): LifetimeTotals {
  const sum = (key: string) => perMonth.reduce((n, m) => n + (m[key] ?? 0), 0);
  return {
    people: sum("1"),
    before: sum("before"),
    days: Object.fromEntries(DAY_MARKS.map((d) => [d, sum(String(d))])),
    months: Object.fromEntries(MONTH_MARKS.map((m) => [m, sum(`m${m}`)])),
  };
}
