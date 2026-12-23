"use client";

import { UiIcon } from "@/components/UiIcon";
import { useT } from "@/lib/i18n";

/**
 * "Naplánovať výlet" under the map card of a trip's own page on a computer (Peter's pick A, 23 Dec 2026). It opens the
 * first step page the way the phone's bottom button does: the address gets #krok-1 and the plan (components/PlanStep.tsx,
 * which listens for popstate) turns to that page.
 */
export function PlanStartButton() {
  const t = useT();
  const start = () => {
    history.pushState({ planPage: "first" }, "", `${location.pathname}${location.search}#krok-1`);
    window.dispatchEvent(new PopStateEvent("popstate", { state: { planPage: "first" } }));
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
