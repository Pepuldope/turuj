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

export function PlanStartButton() {
  const t = useT();
  const start = () => {
    window.dispatchEvent(new Event(PLAN_START_EVENT));
  };
  return (
    <button
      type="button"
      onClick={start}
      className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-base font-extrabold text-[var(--accent-contrast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
    >
      {t("Naplánovať výlet")}
      <UiIcon name="chev" size={16} />
    </button>
  );
}
