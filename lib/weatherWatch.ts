// Forecast-got-worse alerts (C314, tester feedback 27 Dec 2026: "a warning that a storm or a gale is coming").
// Every plan with the evening reminder on is also watched: from three days before the walk until it starts,
// the cron asks MET Norway again every few hours, and when a danger appears in the hours of the walk that was
// not there before (storms, heavy rain, heavy snow, strong wind), the phone gets one short message.
// At most two per plan, none at night. The message says the forecast got worse; it never says a day is safe,
// and it says plainly that mountain forecasts are rough (MET's global model, weather-sun-dial.md).
import { dayInSentence, isoDate } from "@/lib/days";
import type { EveJob } from "@/lib/eve";
import { tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import type { Message } from "@/lib/pushPlan";
import { weatherNotes } from "@/lib/weather";
import type { WeatherForecast } from "@/lib/weather";
import { clockShort, wallClock, zonedDate } from "@/lib/zoned";

export type Danger = "thunder" | "heavyrain" | "heavysnow" | "wind";
/** Worst first: the message names the worst new one. */
export const DANGERS: readonly Danger[] = ["thunder", "heavyrain", "heavysnow", "wind"];

/** The watch starts this long before the walk: further out the forecast changes too much to be worth a message. */
export const WATCH_AHEAD_MS = 3 * 24 * 3600_000;
/** How often the forecast is asked again (MET updates about every hour, ECMWF runs every 6). */
export const CHECK_EVERY_MS = 3 * 3600_000;
/** On the last day before the walk, more often. */
export const CHECK_EVERY_LAST_DAY_MS = 90 * 60_000;
/** A plan gets at most this many alerts. */
export const MAX_ALERTS = 2;
/** Two alerts never come closer together than this. */
export const MIN_GAP_MS = 6 * 3600_000;
/** Wind in m/s at the trailhead that makes it worth a message (the trip page's strong-wind note starts at 15). */
export const WIND_ALERT = 15;
/** No message between these Slovak hours: the check waits for the morning instead. */
export const QUIET_FROM_H = 21;
export const QUIET_TO_H = 7;

/** What the cron keeps per watched plan (push_plan kind "wx", in its message column). */
export interface Watch {
  job: EveJob;
  /** Dangers already known: the page showed them, or an alert named them. null before the first check. */
  seen: Danger[] | null;
  /** true: the first check only notes what is there (the plan was made with this forecast in view). */
  quietFirst: boolean;
  sent: number;
  /** When the last alert went, ms; 0 for none. */
  lastAt: number;
}

/** A new watch for a plan; null when the walk is already under way or past. */
export function newWatch(job: EveJob, now = Date.now()): { watch: Watch; at: number } | null {
  if (job.from <= now) return null;
  const start = job.from - WATCH_AHEAD_MS;
  // Planned inside the window: the trip page showed this forecast, so what it holds is known.
  return { watch: { job, seen: null, quietFirst: start <= now, sent: 0, lastAt: 0 }, at: Math.max(now, start) };
}

/** The dangers in the hours of the walk. */
export function dangersIn(forecast: WeatherForecast, job: Pick<EveJob, "from" | "to">): Danger[] {
  const from = new Date(job.from);
  const to = new Date(job.to);
  const out = new Set<Danger>();
  for (const n of weatherNotes(forecast, null, from, to)) if (n.danger) out.add(n.danger);
  const wind = Math.max(
    0,
    ...forecast.steps
      .filter((s) => {
        const t = new Date(s.t).getTime();
        return t < job.to && t + s.hours * 3600_000 > job.from;
      })
      .map((s) => s.wind)
  );
  if (wind >= WIND_ALERT) out.add("wind");
  return DANGERS.filter((d) => out.has(d));
}

function quiet(at: number): boolean {
  const h = wallClock(at).h;
  return h >= QUIET_FROM_H || h < QUIET_TO_H;
}

/** The first moment after `at` outside the quiet hours. */
export function nextAwake(at: number): number {
  if (!quiet(at)) return at;
  const w = wallClock(at);
  const day = w.h >= QUIET_FROM_H ? w.d + 1 : w.d;
  return zonedDate(w.y, w.mo, day, QUIET_TO_H, 0).getTime();
}

/** When to look again, or null when the walk starts before that. */
function nextCheck(job: EveJob, now: number): number | null {
  const step = job.from - now <= 24 * 3600_000 ? CHECK_EVERY_LAST_DAY_MS : CHECK_EVERY_MS;
  const at = nextAwake(now + step);
  return at < job.from ? at : null;
}

/** The first hour of a danger in the walk, "14:00", for the message. */
function firstHour(forecast: WeatherForecast, job: EveJob, d: Danger): string | null {
  const hit = forecast.steps.find((s) => {
    const t = new Date(s.t).getTime();
    if (!(t < job.to && t + s.hours * 3600_000 > job.from)) return false;
    if (d === "wind") return s.wind >= WIND_ALERT;
    return dangersIn({ updated: forecast.updated, steps: [s] }, { from: Math.max(job.from, t), to: Math.min(job.to, t + s.hours * 3600_000) }).includes(d);
  });
  return hit ? clockShort(Math.max(job.from, new Date(hit.t).getTime())) : null;
}

function dangerWords(d: Danger, lang: Lang, at: string | null, wind: number): string {
  if (d === "thunder") return at ? tr(lang, "búrky okolo {time}", { time: at }) : tr(lang, "búrky");
  if (d === "heavyrain") return at ? tr(lang, "silný dážď okolo {time}", { time: at }) : tr(lang, "silný dážď");
  if (d === "heavysnow") return at ? tr(lang, "husté sneženie okolo {time}", { time: at }) : tr(lang, "husté sneženie");
  return tr(lang, "silný vietor do {wind} m/s", { wind });
}

/** The alert's text. `fresh` are the new dangers, worst first. */
export function alertMessage(job: EveJob, forecast: WeatherForecast, fresh: Danger[], now: number): Message {
  const lang = job.lang;
  const day = dayInSentence(isoDate(new Date(job.from)), new Date(now), lang);
  const wind = Math.round(
    Math.max(0, ...forecast.steps.filter((s) => new Date(s.t).getTime() < job.to && new Date(s.t).getTime() + s.hours * 3600_000 > job.from).map((s) => s.wind))
  );
  const words = fresh.slice(0, 2).map((d) => dangerWords(d, lang, firstHour(forecast, job, d), wind));
  const what = words.join(tr(lang, " a "));
  return {
    title: tr(lang, "Predpoveď sa zhoršila · {name}", { name: job.name }),
    body: [
      tr(lang, "Na výlet {day} teraz hlásia {what}.", { day, what }),
      tr(lang, "Pozrite si plán, možno iný čas alebo deň. Predpoveď v horách nemusí sedieť presne."),
    ].join(" "),
    url: `${lang === "en" ? "/en" : ""}/ulozene?otvorit=${encodeURIComponent(job.slug)}`,
    tag: `turuj-${job.slug}-wx`,
  };
}

/**
 * One check. `forecast` null: MET did not answer, look again later. Returns the alert to send (if any), the
 * watch as it is after the check, and when to look next (null: the watch is over).
 */
export function checkWatch(
  watch: Watch,
  forecast: WeatherForecast | null,
  now = Date.now()
): { alert: Message | null; watch: Watch; next: number | null } {
  const next = nextCheck(watch.job, now);
  if (!forecast || forecast.steps.length === 0) return { alert: null, watch, next };
  const found = dangersIn(forecast, watch.job);
  if (watch.seen === null && watch.quietFirst) return { alert: null, watch: { ...watch, seen: found }, next };
  const seen = watch.seen ?? [];
  const fresh = found.filter((d) => !seen.includes(d));
  // Dangers that went away are forgotten, so one that comes back is news again.
  const kept = seen.filter((d) => found.includes(d));
  const canSend = fresh.length > 0 && watch.sent < MAX_ALERTS && now - watch.lastAt >= MIN_GAP_MS && !quiet(now);
  if (!canSend) {
    // Not sent now (night, too soon): leave the new ones out of `seen`, so the next check can still tell.
    return { alert: null, watch: { ...watch, seen: kept }, next: fresh.length > 0 && quiet(now) && watch.sent < MAX_ALERTS ? earlier(next, nextAwake(now), watch.job) : next };
  }
  return {
    alert: alertMessage(watch.job, forecast, fresh, now),
    watch: { ...watch, seen: found, sent: watch.sent + 1, lastAt: now },
    next: watch.sent + 1 >= MAX_ALERTS ? null : next,
  };
}

function earlier(a: number | null, b: number, job: EveJob): number | null {
  const t = a === null ? b : Math.min(a, b);
  return t < job.from ? t : null;
}

/** Only well-formed watches come out of the database. */
export function parseWatch(raw: string): Watch | null {
  try {
    const w = JSON.parse(raw) as Watch;
    if (!w?.job || typeof w.job.from !== "number" || typeof w.job.to !== "number") return null;
    const seen = Array.isArray(w.seen) ? w.seen.filter((d): d is Danger => DANGERS.includes(d)) : null;
    return { job: w.job, seen, quietFirst: !!w.quietFirst, sent: Number(w.sent) || 0, lastAt: Number(w.lastAt) || 0 };
  } catch {
    return null;
  }
}
