import { MONTH_SHORT_EN, tr } from "@/lib/lang";
import { addDaysIso } from "@/lib/days";
import type { Lang } from "@/lib/lang";
import type { Closure } from "@/lib/types";

interface MonthDay {
  month: number; // 1-12
  day: number;
}

function parseDate(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

function monthDay(iso: string): MonthDay {
  const { m, d } = parseDate(iso);
  return { month: m, day: d };
}

function monthDayValue({ month, day }: MonthDay): number {
  return month * 100 + day;
}

/**
 * True if `today` (an ISO YYYY-MM-DD date) falls within the closure's range.
 *
 * - `jednorazova`: plain calendar-date range comparison, year included.
 * - `rocna`: recurring annual range compared by month/day only, ignoring
 *   year. Handles ranges that wrap the new year (e.g. TANAP 1 Nov - 31 May).
 */
export function isClosureActive(closure: Closure, today: string): boolean {
  if (closure.kind === "jednorazova") {
    return today >= closure.starts_on && today <= closure.ends_on;
  }

  // rocna
  const start = monthDayValue(monthDay(closure.starts_on));
  const end = monthDayValue(monthDay(closure.ends_on));
  const now = monthDayValue(monthDay(today));

  if (start <= end) {
    // Normal range within one calendar year, e.g. 1 Apr - 30 Apr.
    return now >= start && now <= end;
  }
  // Wraps the new year, e.g. 1 Nov - 31 May.
  return now >= start || now <= end;
}

/** Closure rules last checked longer ago than this read as unverified, not as known (outside review A54). */
export const STALE_AFTER_MONTHS = 13;

/** True when rules verified on `verifiedOn` are too old to vouch for `today` (both ISO YYYY-MM-DD). */
export function closureRulesStale(verifiedOn: string, today: string): boolean {
  const v = parseDate(verifiedOn);
  const months = v.m - 1 + STALE_AFTER_MONTHS;
  const limit = `${v.y + Math.floor(months / 12)}-${String((months % 12) + 1).padStart(2, "0")}-${String(v.d).padStart(2, "0")}`;
  return today > limit;
}

/** Returns the active closures for `today` (ISO YYYY-MM-DD), if any. */
export function activeClosures(closures: Closure[], today: string): Closure[] {
  return closures.filter((c) => isClosureActive(c, today));
}

/** "1. 11. do 31. 5." for a yearly closure (English "1 Nov to 31 May"); with the year for a one-off one. */
export function closurePeriod(c: Closure, lang: Lang = "sk"): string {
  const short = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    if (lang === "en") return c.kind === "jednorazova" ? `${d} ${MONTH_SHORT_EN[m - 1]} ${y}` : `${d} ${MONTH_SHORT_EN[m - 1]}`;
    return c.kind === "jednorazova" ? `${d}. ${m}. ${y}` : `${d}. ${m}.`;
  };
  if (openEnded(c)) return `${short(c.starts_on)} ${lang === "en" ? "until further notice" : "do odvolania"}`;
  return `${short(c.starts_on)} ${lang === "en" ? "to" : "do"} ${short(c.ends_on)}`;
}

/** A one-off closure with no end date ("do odvolania", Čachtický hrad under repair): the rule's ends_on is 9999-12-31. */
export function openEnded(c: Closure): boolean {
  return c.kind === "jednorazova" && c.ends_on >= "9999";
}

/** "1. 11.–31. 5." as a short span; English "1 Nov–31 May". */
export function closureSpan(c: Closure, lang: Lang = "sk"): string {
  if (openEnded(c)) return `${lang === "en" ? "from" : "od"} ${closurePeriod(c, lang)}`;
  return closurePeriod(c, lang).replace(lang === "en" ? " to " : " do ", "–");
}

/** A yearly "D. M." date from the rules ("2026-11-01" or "11-01") written for the page's language. */
export function seasonDateIn(lang: Lang, iso: string): string {
  const parts = iso.split("-").map(Number);
  const [m, d] = parts.slice(-2);
  return lang === "en" ? `${d} ${MONTH_SHORT_EN[m - 1]}` : `${d}.\u00a0${m}.`;
}

/** Who keeps the closure, from the rule id ("tanap-…" -> TANAP). Unknown prefix: the official source. */
export function closureManager(c: Closure, lang: Lang = "sk"): string {
  if (c.id.startsWith("tanap-")) return "TANAP";
  if (c.id.startsWith("malafatra-")) return "NP Malá Fatra";
  if (c.id.startsWith("ssj-")) return tr(lang, "Správa slovenských jaskýň");
  if (c.id.startsWith("hrad-")) return tr(lang, "správca hradu");
  return tr(lang, "správca územia");
}

/**
 * The closed line on a home card (Peter, 31 Dec 2026: it said "Zajtra je chodník uzavretý", as if only tomorrow
 * mattered). Says the trip is closed now with the day it opens again, when we know it; "do odvolania" when the
 * closure has no end; and the from-to dates when it is open today but closed on the day the list plans for.
 * `day` is the list's day, `today` the Slovak date (both YYYY-MM-DD). Null when nothing covers `day`.
 * `short` for the list card's one-line pill (Peter 31 Dec: the long one broke over two lines and cut the date off):
 * "Uzavretý · otvára sa 16. 6."; the map pop-up has room for "Momentálne uzavretý · otvára sa 16. 6.".
 */
export function closedLine(closures: Closure[], day: string, today: string, lang: Lang = "sk", short = false): string | null {
  const active = activeClosures(closures, day);
  if (active.length === 0) return null;
  if (active.some(openEnded)) return tr(lang, "Uzavretý do odvolania");
  if (activeClosures(closures, today).length === 0) {
    return tr(lang, "Uzavretý {span}", { span: closureSpan(active[0], lang) });
  }
  // The first day no closure covers (closures can follow one another); a year is enough to look ahead.
  let open: string | null = null;
  for (let i = 1; i <= 366 && open === null; i++) {
    const d = addDaysIso(day, i);
    if (activeClosures(closures, d).length === 0) open = d;
  }
  if (open === null) return tr(lang, short ? "Uzavretý" : "Momentálne uzavretý");
  // No year: it is always within the coming year, and the card has little room.
  const [, m, d] = open.split("-").map(Number);
  const when = lang === "en" ? `${d} ${MONTH_SHORT_EN[m - 1]}` : `${d}.\u00a0${m}.`;
  return tr(lang, short ? "Uzavretý · otvára sa {when}" : "Momentálne uzavretý · otvára sa {when}", { when });
}
