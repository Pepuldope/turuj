"use client";

import { usePathname } from "next/navigation";
import { useApplySaved } from "@/components/useOpenSaved";
import { UiIcon } from "@/components/UiIcon";
import { useLang, useT } from "@/lib/i18n";
import { nextPlan, planDay } from "@/lib/nextPlan";
import { useSavedTrips } from "@/lib/savedTrips";
import type { SavedTrip } from "@/lib/savedTrips";
import { useTripSettings } from "@/lib/tripSettings";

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
  const mine = useMyPlan();
  const start = () => {
    window.dispatchEvent(new Event(PLAN_START_EVENT));
  };
  if (mine) return <MyPlanStart big={big} plan={mine} />;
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

/**
 * The trip's next saved plan (today or later), for the intro page's "Môj plán" (Peter's pick P1, 2 Jan 2027): with a plan
 * saved, the intro's main button opens it instead of starting a new one, so reaching the intro from Moje výlety or a
 * search never feels like starting over.
 */
export function useMyPlan(): { trip: SavedTrip; label: string; open: () => void } | null {
  const t = useT();
  const lang = useLang();
  const path = usePathname();
  const { trips } = useSavedTrips();
  const { today } = useTripSettings();
  const apply = useApplySaved();
  const slug = /\/trasa\/([^/?#]+)/.exec(path ?? "")?.[1];
  if (!slug || !today) return null;
  const trip = nextPlan(
    trips.filter((x) => x.slug === decodeURIComponent(slug)),
    today,
  );
  if (!trip) return null;
  const day = planDay(trip.date, today, lang);
  return {
    trip,
    label: t("Môj plán · {day}", { day: `${day.word} ${day.date}` }),
    open: () => {
      apply(trip);
      openPlanPage("result");
    },
  };
}

/** The intro's start, with a saved plan: "Môj plán · sobota 9. 1." big, "Naplánovať iný deň" small under it. */
export function MyPlanStart({ big = false, plan }: { big?: boolean; plan: NonNullable<ReturnType<typeof useMyPlan>> }) {
  const t = useT();
  return (
    <div className="flex w-full flex-col items-stretch gap-1">
      <button
        type="button"
        onClick={plan.open}
        className={`flex w-full cursor-pointer items-center justify-center gap-2 bg-[var(--accent)] px-4 font-extrabold ${big ? "min-h-16 rounded-2xl text-[21px] shadow-[0_6px_18px_color-mix(in_srgb,var(--accent)_35%,transparent)]" : "min-h-[52px] rounded-xl text-base"} text-[var(--accent-contrast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]`}
      >
        <UiIcon name="bookmark" size={big ? 20 : 17} />
        <span className="truncate">{plan.label}</span>
      </button>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(PLAN_START_EVENT))}
        className="min-h-10 cursor-pointer self-center px-3 text-[14.5px] font-bold text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        {t("Naplánovať iný deň")}
      </button>
    </div>
  );
}
