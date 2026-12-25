"use client";

import { UiIcon } from "@/components/UiIcon";
import { useT } from "@/lib/i18n";

/**
 * "Naplánovať výlet" under the map card of a trip's own page on a computer (Peter's pick A, 23 Dec 2026). It opens the
 * first step page the way the phone's bottom button does (components/PlanStep.tsx listens for this event, pushes #krok-1
 * and turns the page). A made-up popstate did that before, but Next.js reads a popstate without its own history state as
 * a page it doesn't know and reloaded the whole page a second later (Peter, 23 Dec 2026).
 */
export const PLAN_START_EVENT = "turuj:plan-start";
/** Turns to one plan page by its step id ("places", "result"…), from outside the steps (the intro's sight cards, VisitLink). */
export const PLAN_PAGE_EVENT = "turuj:plan-page";
export const openPlanPage = (id: string) => window.dispatchEvent(new CustomEvent<string>(PLAN_PAGE_EVENT, { detail: id }));

/** big: the intro's main action at the top of the computer's planner card (Peter, 24 Dec 2026: the plan button must win
 * attention, on top of the card with the full map under it, so it shows on the first screen of small laptops too). */
export function PlanStartButton({ big = false }: { big?: boolean }) {
  const t = useT();
  const start = () => {
    window.dispatchEvent(new Event(PLAN_START_EVENT));
  };
  return (
    <button
      type="button"
      onClick={start}
      className={`flex w-full cursor-pointer items-center justify-center gap-1.5 bg-[var(--accent)] px-4 font-extrabold ${big ? "min-h-16 rounded-2xl text-[21px] shadow-[0_6px_18px_color-mix(in_srgb,var(--accent)_35%,transparent)]" : "min-h-[52px] rounded-xl text-base"} text-[var(--accent-contrast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]`}
    >
      {t("Naplánovať výlet")}
      <UiIcon name="chev" size={big ? 20 : 16} />
    </button>
  );
}
