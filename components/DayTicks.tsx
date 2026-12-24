"use client";

import type { DayPlan } from "@/lib/dayPlan";
import { formatTime } from "@/lib/format";
import { useT } from "@/lib/i18n";

const NB = " ";

/**
 * The day's times on one line under the sun dial (Peter's pick M2, 22 Dec 2026): leaving and home at the ends, the walk
 * with its goal in the middle. It replaces the separate times row on a phone's "Váš deň" (app/globals.css), so the
 * times sit with the dial they belong to. `goal` is the time at the goal, `goalWord` its noun ("hrad", "vrchol").
 */
export function DayTicks({ plan, goal, goalWord }: { plan: DayPlan; goal: Date | null; goalWord: string | null }) {
  const t = useT();
  const first = plan.segments[0];
  const last = plan.segments[plan.segments.length - 1];
  const leg = first.kind === "drive-there";
  const back = last.kind === "drive-back";
  const walk = `${formatTime(plan.hikeStart)}${NB}–${NB}${formatTime(plan.hikeEnd)}`;
  const mid = goal && goalWord ? `${t("túra")} · ${goalWord} ~${formatTime(goal)}` : t("túra");
  const cells: { time: string; word: string; align: string }[] =
    leg || back
      ? [
          { time: formatTime(leg ? first.start : plan.hikeStart), word: t(leg ? "odchod" : "túra"), align: "items-start text-left" },
          { time: walk, word: mid, align: "items-center text-center" },
          { time: formatTime(back ? last.end : plan.hikeEnd), word: t(back ? "doma" : "späť"), align: "items-end text-right" },
        ]
      : [
          { time: formatTime(plan.hikeStart), word: t("túra"), align: "items-start text-left" },
          ...(goal && goalWord ? [{ time: `~${formatTime(goal)}`, word: goalWord, align: "items-center text-center" }] : []),
          { time: formatTime(plan.hikeEnd), word: t("späť"), align: "items-end text-right" },
        ];
  return (
    <div data-day-ticks className="hidden justify-between gap-2 px-3.5 pt-2 pb-1">
      {cells.map((c, i) => (
        <div key={i} className={`flex min-w-0 flex-col ${c.align}`}>
          <span aria-hidden="true" className="h-2 w-0.5 bg-[var(--muted)]" />
          <span className="font-data text-[17px] leading-tight font-bold whitespace-nowrap">{c.time}</span>
          <span className="text-xs leading-tight text-[var(--muted)]">{c.word}</span>
        </div>
      ))}
    </div>
  );
}
