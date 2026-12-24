import { closureRulesStale, isClosureActive } from "@/lib/closures";
import { todayIso } from "@/lib/homeOrder";

/** A closure rule's dates (data/closure-rules.json), as the page gets them. */
export interface ClosureDates {
  id: string;
  kind: "rocna" | "jednorazova";
  starts_on: string;
  ends_on: string;
  verified_on: string;
}

/**
 * The rules whose stretches no custom route may use: in force today or within the next 30 days (the day is picked
 * later, usually soon), and every rule not checked for 13 months (missing or old data never reads as open).
 */
export function closedRuleIds(rules: ClosureDates[], now: Date = new Date()): string[] {
  const today = todayIso(now);
  const soon = todayIso(new Date(now.getTime() + 30 * 86400000));
  return rules
    .filter((r) => {
      const c = { ...r, trail_id: "", reason: "", source_url: "" };
      return isClosureActive(c, today) || isClosureActive(c, soon) || closureRulesStale(r.verified_on, today);
    })
    .map((r) => r.id);
}

/** Site closures (a cave or castle shut for the season): the walk round them stays open, the trip page warns. */
const SITE_RULE = /^(ssj|hrad|jaskyna)-/;

/**
 * Trail closures that the path maps cannot draw (the rule names no sections or route refs, only probes, e.g. TANAP's
 * winter closure of the whole Juráňova dolina). The page is built ahead, so the dates are checked in the browser:
 * while one of these is in force (closedRuleIds), the place gets no custom route at all.
 */
export function unmappedTrailRules<R extends ClosureDates & { reason: string; selector?: unknown }>(tripRuleIds: string[], rules: R[]): R[] {
  return rules.filter((r) => {
    if (!tripRuleIds.includes(r.id) || SITE_RULE.test(r.id)) return false;
    const sel = (r.selector ?? {}) as { sections?: unknown[]; route_refs?: unknown[] };
    return !sel.sections?.length && !sel.route_refs?.length;
  });
}
