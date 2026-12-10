import type { DayPlan } from "@/lib/dayPlan";
import { hhmmToMin, dryFix, latestSetStart, startTime } from "@/lib/kedyTimeline";
import type { KedyCard, KedyWarning, WarnFix } from "@/lib/kedyTimeline";
import { decimal, tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { frostAllDay, tripWeatherReport, weatherNotes } from "@/lib/weather";
import type { TripWeatherReport, WeatherForecast } from "@/lib/weather";
import { clock, clockShort } from "@/lib/zoned";

// The "Kedy" step's warnings as plain data in, plain data out, so they can be tested (outside review A11,
// 6 Dec 2026: they lived inside components/KedyStep.tsx, where no test reached them).

const MIN = 60000;

/** What the warnings need from the step's props (components/KedyStep.tsx KedyProps). */
export interface WarningInput {
  plan: DayPlan | null;
  loading: boolean;
  weather: { below: WeatherForecast | null; above: WeatherForecast | null; loading: boolean };
  transit: boolean;
  lateText: ((latestStart: string) => string) | null;
  latestPassed: boolean;
  tooLong: boolean;
  tanapLate: "late" | "early" | null;
}

/** "Môže pršať 8:00–10:00 (mierne, do 0,8 mm/h). Vezmite si nepremokavú bundu." Also the warnings recap's line. The span never breaks at its dash (word joiners). */
export function wetText(wet: NonNullable<TripWeatherReport["wet"]>, lang: Lang): string {
  const how = wet.mmPerHour >= 0.1 ? tr(lang, " ({how}, do {mm} mm/h)", { how: tr(lang, wet.mmPerHour < 0.5 ? "slabo" : wet.mmPerHour < 2 ? "mierne" : "výdatne"), mm: decimal(lang, wet.mmPerHour) }) : "";
  return `${tr(lang, wet.snow ? "Môže snežiť" : wet.sleet ? "Môže pršať so snehom" : "Môže pršať")} ${wet.when.replace("–", "\u2060–\u2060")}${how}. ${tr(lang, "Vezmite si nepremokavú bundu.")}`;
}

/**
 * Each warning on its own (Peter, 2026-11-12: never rain, frost and after-dark in one box), with its cause and,
 * where there is one, its way out as a tap. Nothing the old step or the recap showed is dropped: the late start,
 * a start before sunrise, the TANAP daylight rule, rain or snow, storms, wind and frost. `cards` null: only the list is needed.
 * The ways out are times to set: departures with a leg (Peter, 2026-11-13), the walk start without one.
 */
/** `dayFix`: the best dry day from the day tiles, offered when no drier time the same day exists. */
export function stepWarnings(p: WarningInput, lang: Lang, cards: KedyCard[] | null, dayFix: WarnFix | null = null): KedyWarning[] {
  const t = (sk: string) => tr(lang, sk);
  const plan = p.plan;
  if (!plan || p.loading) return [];
  const out: KedyWarning[] = [];
  const current = hhmmToMin(clock(startTime(plan)));
  const latest = latestSetStart(plan);
  const untilFix: WarnFix | null = !p.tooLong && !p.latestPassed && hhmmToMin(clock(latest)) < current ? { kind: "time", start: clock(latest), way: "until" } : null;
  // The first 5 minutes that put the walk at or after sunrise (with a leg: the departure that far before it).
  const afterRise = new Date(Math.ceil((plan.sunrise.getTime() - (plan.hikeStart.getTime() - startTime(plan).getTime())) / (5 * MIN)) * 5 * MIN);
  const afterFix: WarnFix = { kind: "time", start: clock(afterRise), way: "after" };

  if (p.lateText) out.push({ key: "late", tone: "warn", text: p.lateText(clockShort(latest)), fix: untilFix });
  if (plan.startsInDark) out.push({ key: "dark", tone: "warn", text: t("Túra začína pred východom slnka, vezmite si čelovku."), fix: afterFix });
  if (p.tanapLate) {
    out.push({
      key: "tanap",
      tone: "warn",
      text:
        p.tanapLate === "late"
          ? t("V Tatranskom národnom parku (TANAP) sa mimo obcí smie chodiť len od východu do západu slnka. Vyrazte skôr alebo vyberte kratší výlet.")
          : t("V Tatranskom národnom parku (TANAP) sa mimo obcí smie chodiť len od východu do západu slnka. Vyrazte až po východe slnka."),
      fix: p.tanapLate === "late" ? untilFix : afterFix,
    });
  }

  const below = p.weather.below;
  if (below && !p.weather.loading) {
    const notes = weatherNotes(below, p.weather.above, plan.hikeStart, plan.hikeEnd, lang);
    const stormy = notes.some((n) => n.strong);
    // By bus or train the window is the whole day out: waiting at a stop is outdoors too.
    const from = p.transit ? plan.segments[0].start : plan.hikeStart;
    const to = p.transit ? plan.segments[plan.segments.length - 1].end : plan.hikeEnd;
    const wet = tripWeatherReport(below, p.weather.above, from, to, { from: plan.hikeStart, to: plan.hikeEnd }, lang)?.wet ?? null;
    const dry = cards ? (dryFix(cards) ?? dayFix) : null;
    if (wet && !stormy) out.push({ key: "wet", tone: "warn", text: wetText(wet, lang), fix: dry });
    notes.forEach((n, i) => {
      // Frost at every start of the day (winter): no time clears it, so it says what to take instead (Peter, 2 Dec 2026).
      if (n.frost && frostAllDay(below, p.weather.above, plan.hikeStart, plan.hikeEnd, plan.sunrise, plan.sunset)) {
        out.push({ key: "frost-all-day", tone: "warn", text: t("Mráz celý deň, iný čas to nezmení. Chodník môže byť zľadovatený, vezmite si teplé oblečenie a nesmeky."), fix: null, stuck: true });
      } else out.push({ key: `weather-${i}`, tone: n.strong ? "danger" : "warn", text: n.text, fix: n.strong ? dry : null });
    });
  }
  return out;
}

