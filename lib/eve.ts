// The evening-before reminder (C89): one push at 19:00 the evening before the trip day. What it says is
// worked out when it is sent (fresh forecast), from the small job the page left with the plan.
// Closure data is safety data: the message never says a trail is open. A known closure is stated with
// its end date; with no data the closure line is left out (the trip page says "Stav chodníka neoverený").
import { MONTH_SHORT_EN, tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { isClosureActive } from "@/lib/closures";
import { floorTo5, planTooLong } from "@/lib/days";
import type { Closure } from "@/lib/types";
import { skyKind, summarize, tripWeatherReport, weatherNotes } from "@/lib/weather";
import type { WeatherForecast } from "@/lib/weather";
import { clockShort, wallClock, zonedDate } from "@/lib/zoned";
import type { Message } from "@/lib/pushPlan";

/** The reminder comes at this Slovak clock hour the evening before, unless the person picked another on /nastavenia. */
export const EVE_HOUR = 19;
/** The hours a person may pick: evenings only (the title says "tomorrow", EVE_STALE_MS assumes an evening). */
export const EVE_HOUR_MIN = 17;
export const EVE_HOUR_MAX = 21;

/** A picked hour as the server takes it: whole evening hours only, anything else is 19. */
export function eveHourOf(v: unknown): number {
  const h = Number(v);
  return Number.isInteger(h) && h >= EVE_HOUR_MIN && h <= EVE_HOUR_MAX ? h : EVE_HOUR;
}
/** Planned at most this far ahead (the forecast reaches about 9 days). */
export const EVE_MAX_AHEAD_MS = 8 * 24 * 3600_000;

/** What the page leaves for the cron. Numbers only, and the public place of the trailhead. */
export interface EveJob {
  name: string;
  slug: string;
  lang: Lang;
  /** Trailhead or parking, where the forecast is asked. */
  lat: number;
  lon: number;
  /** The walk, ms since epoch. */
  from: number;
  to: number;
  /** Latest departure that is still safe, ms; null when the plan has none. */
  leave: number | null;
  /** End dates (YYYY-MM-DD) of the closure rules that cover the trip day. */
  closedUntil: string[];
}

/** 19:00 (or the picked hour) the evening before an ISO day, as ms; null for a bad date. */
export function eveAtFor(date: string, hour = EVE_HOUR): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  return zonedDate(Number(m[1]), Number(m[2]), Number(m[3]) - 1, eveHourOf(hour), 0).getTime();
}

/** What the server needs for a plan's evening reminder; null when the day plan is not for that day. Used by the switch on the trip page and by moving a plan to another day. */
export function eveJobFor(
  trip: { name: string; slug: string; key?: string; date: string },
  plan: { hikeStart: Date; hikeEnd: Date; latestStart: Date; sunrise: Date; segments: { start: Date }[] },
  sun: { lat: number; lon: number },
  lang: Lang,
  closures: { starts_on: string; ends_on: string; kind?: Closure["kind"] }[],
): EveJob | null {
  if (new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(plan.hikeStart) !== trip.date) return null;
  return {
    name: trip.name,
    // The plan's key (C235: a route can hold several plans), so each plan has its own reminder and opens itself.
    slug: trip.key ?? trip.slug,
    lang,
    lat: Math.round(sun.lat * 1e4) / 1e4,
    lon: Math.round(sun.lon * 1e4) / 1e4,
    from: plan.hikeStart.getTime(),
    to: plan.hikeEnd.getTime(),
    // Rounded down to 5 min like the page, and none when the page calls the walk too long for the day (review A22).
    leave: planTooLong(plan, ((plan.hikeStart.getTime() - (plan.segments[0]?.start ?? plan.hikeStart).getTime()) / 60_000) || null)
      ? null
      : floorTo5(plan.latestStart).getTime(),
    closedUntil: closedUntilFor(trip.date, closures),
  };
}

/** Can the evening reminder still be sent for this day? Not on the day itself, not past 19:00 the day before, not beyond the horizon. */
export function eveWanted(date: string, now = Date.now(), ahead = EVE_MAX_AHEAD_MS, hour = EVE_HOUR): number | null {
  const at = eveAtFor(date, hour);
  return at !== null && at > now && at < now + ahead ? at : null;
}

function dateWords(iso: string, lang: Lang): string {
  const [y, m, d] = iso.split("-").map(Number);
  return lang === "en" ? `${d} ${MONTH_SHORT_EN[m - 1]} ${y}` : `${d}. ${m}. ${y}`;
}

/** The title and the one-to-four short lines. `forecast` null: MET did not answer, the weather line is left out. */
export function eveMessage(job: EveJob, forecast: WeatherForecast | null): Message {
  const lang = job.lang;
  const from = new Date(job.from);
  const to = new Date(job.to);
  const lines: string[] = [];

  const report = forecast ? tripWeatherReport(forecast, null, from, to, undefined, lang) : null;
  if (forecast && report) {
    const temp = report.tempMin === report.tempMax ? `${report.tempMax}` : tr(lang, "{a} až {b}", { a: report.tempMin, b: report.tempMax });
    const worst = report.worst.charAt(0).toUpperCase() + report.worst.slice(1);
    let line = `${worst}, ${temp} °C`;
    const storm = forecast.steps.find((s) => {
      const t = new Date(s.t).getTime();
      return t < job.to && t + s.hours * 3600_000 > job.from && s.symbol?.includes("thunder");
    });
    if (storm) line += tr(lang, ", búrky okolo {time}", { time: clockShort(Math.max(job.from, new Date(storm.t).getTime())) });
    lines.push(line + ".");
  }

  if (job.leave !== null) lines.push(tr(lang, "Vyrazte najneskôr o {time}.", { time: clockShort(job.leave) }));

  if (job.closedUntil.length > 0) {
    const until = [...job.closedUntil].sort().at(-1)!;
    // A closure until further notice is stored as 9999-12-31 (outside review, Dec 2026: "do 31. 12. 9999").
    lines.push(until >= "9999" ? tr(lang, "Pozor: trasa je zatvorená do odvolania.") : tr(lang, "Pozor: trasa je zatvorená do {date}.", { date: dateWords(until, lang) }));
  }

  if (forecast && report) {
    const summary = summarize(forecast, from, to);
    const kind = summary ? skyKind(summary.symbol) : null;
    if (kind === "thunder" || kind === "heavyrain" || weatherNotes(forecast, null, from, to, lang).some((n) => n.strong))
      lines.push(tr(lang, "Ak bude pršať, pozrite si iný výlet v okolí."));
  }

  if (lines.length === 0) lines.push(tr(lang, "Pozrite si plán a počasie na stránke výletu."));
  // "Zajtra: Sitno" alone read like it came from nowhere (Peter, 15 Nov, C167): the title says what it is about,
  // the body starts with the trip, and a tap opens the saved trip with its own day, start and stops.
  return {
    title: tr(lang, "Pripravte sa na zajtrajší výlet"),
    body: [`${job.name}.`, ...lines].join(" "),
    url: `${lang === "en" ? "/en" : ""}/ulozene?otvorit=${encodeURIComponent(job.slug)}`,
    tag: `turuj-${job.slug}-eve`,
  };
}

/** Which Slovak date a ms instant falls on, "YYYY-MM-DD". */
export function isoDayOf(at: number): string {
  const w = wallClock(at);
  return `${w.y}-${String(w.mo).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
}

/**
 * Closure end dates that cover a day. `closures` is the trip's rule list. A yearly rule ("rocna") is judged
 * by month and day, as on the trip page (lib/closures.ts), and its end is the next one after the day: with
 * the stored years the reminder dropped "trasa je zatvorená" once the rule's year had passed (outside review A21).
 */
export function closedUntilFor(date: string, closures: { starts_on: string; ends_on: string; kind?: Closure["kind"] }[]): string[] {
  return closures
    .filter((c) => (c.kind === "rocna" ? isClosureActive(c as Closure, date) : c.starts_on <= date && date <= c.ends_on))
    .map((c) => {
      if (c.kind !== "rocna") return c.ends_on;
      const end = c.ends_on.slice(5);
      const year = Number(date.slice(0, 4)) + (end >= date.slice(5) ? 0 : 1);
      return `${year}-${end}`;
    });
}
