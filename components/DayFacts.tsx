"use client";

import type { ReactNode } from "react";
import { UiIcon } from "@/components/UiIcon";
import { usePlanSteps } from "@/components/PlanStep";
import type { DayPlan } from "@/lib/dayPlan";
import { formatTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import type { UiIconName } from "@/lib/uiIcons";

/** One fact of the day: a big number first, what it is after it, a quiet line under it; a tap opens the step that sets it. */
export interface DayFact {
  key: string;
  icon: UiIconName;
  /** The fact itself, numbers in the data font: "45 min chôdze · 1,7 km · +68 m". */
  main: ReactNode;
  sub?: ReactNode;
  /** The step that changes it; none for a fact no step sets. */
  step?: string;
}

/**
 * "Váš deň" on a phone (Peter's pick R2, 22 Dec 2026, design D28n8R2oKisnpM3P8P59pj): the trip's facts in one card
 * instead of the four step recaps: the day and its two big times (leave, home), then the walk, the way there and
 * the stops, each opening the step that sets it. The computer keeps the recaps (app/globals.css shows this on the
 * phone's result page only).
 */
export function DayFacts({ plan, dayLine, warn, facts }: { plan: DayPlan; dayLine: ReactNode; warn: boolean; facts: DayFact[] }) {
  const t = useT();
  const api = usePlanSteps();
  const first = plan.segments[0];
  const last = plan.segments[plan.segments.length - 1];
  const leg = first.kind === "drive-there";
  const back = last.kind === "drive-back";
  const open = (step?: string) => (step && api ? () => api.openStep(step) : undefined);
  const when = api?.steps.find((s) => s.id === "when") ? "when" : undefined;
  return (
    <section data-day-facts aria-label={t("Váš deň")} className="hidden flex-col rounded-[var(--radius-card)] border-[1.5px] border-[var(--card-edge)] bg-[var(--card-bg)] px-4 pt-3 pb-1">
      <button type="button" onClick={open(when)} className="flex flex-col gap-1 text-left focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
        <span className="flex items-center justify-between gap-2 text-[13.5px] font-semibold text-[var(--muted)]">
          <span className="flex items-center gap-1.5">
            {warn && <UiIcon name="warn" size={15} className="text-[var(--warn)]" />}
            {dayLine}
          </span>
          <UiIcon name="chev" size={16} />
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2 pb-2.5">
          <span className="font-data text-[clamp(1.8rem,9.5vw,2.2rem)] leading-none font-bold">{formatTime(leg ? first.start : plan.hikeStart)}</span>
          <span className="text-[15px] text-[var(--muted)]">{t(leg ? "odchod" : "túra")}</span>
          <span className="font-data ml-2 text-[clamp(1.8rem,9.5vw,2.2rem)] leading-none font-bold">{formatTime(back ? last.end : plan.hikeEnd)}</span>
          <span className="text-[15px] text-[var(--muted)]">{t(back ? "doma" : "späť")}</span>
        </span>
      </button>
      <ul className="flex flex-col">
        {facts.map((f) => {
          const inner = (
            <>
              <span className="shrink-0 text-[var(--accent)]">
                <UiIcon name={f.icon} size={19} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[16px] leading-snug">{f.main}</span>
                {f.sub && <span className="text-[13.5px] leading-snug text-[var(--muted)]">{f.sub}</span>}
              </span>
              {f.step && <UiIcon name="chev" size={16} className="shrink-0 text-[var(--muted)]" />}
            </>
          );
          const row = "flex min-h-[52px] w-full items-center gap-3 border-t border-[var(--border)] py-2 text-left";
          return (
            <li key={f.key}>
              {f.step && api ? (
                <button type="button" onClick={open(f.step)} className={`${row} focus-visible:outline-2 focus-visible:outline-[var(--accent)]`}>
                  {inner}
                </button>
              ) : (
                <div className={row}>{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
