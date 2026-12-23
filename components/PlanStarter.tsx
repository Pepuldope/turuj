"use client";

import { PlanStartButton } from "@/components/PlanStartButton";
import { RouteRows } from "@/components/RouteRows";
import { formatDuration } from "@/lib/format";
import { useLang, useT } from "@/lib/i18n";
import type { RouteBrief } from "@/lib/tripSchema";
import type { RouteWalk } from "@/lib/walkFacts";
import { formatKm } from "@/lib/walkFacts";

/**
 * The first card under a trip's photo: plan this trip (Peter, 23 Dec 2026: "We are not an info page, we make trips!
 * The info page should be trying to put you into the planner"). The routes to pick from and "Naplánovať výlet" come
 * before any text, so the first screen of every laptop and phone shows what to do next.
 */
export function PlanStarter({
  routes,
  at,
  walks,
  facts,
}: {
  routes: RouteBrief[];
  /** The route on this page, in `routes`. */
  at: number;
  walks: Record<string, RouteWalk>;
  /** A place with one route: its numbers, said in one line instead of a list. */
  facts: { distanceM: number; ascentM: number; walkMin: number };
}) {
  const t = useT();
  const lang = useLang();
  const several = routes.length > 1;
  return (
    <section data-plan-starter aria-label={t("Naplánujte si výlet")} className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--card-edge)] bg-[var(--card-bg)] p-4 shadow-[var(--shadow-card)] lg:p-5">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-[1.35rem] leading-tight font-extrabold">{t("Naplánujte si výlet")}</h2>
        <p className="text-[14px] leading-snug text-[var(--muted)]">
          {several ? t("Vyberte trasu. V ďalších krokoch pridáme cestu, zastávky a kedy vyraziť, aby ste boli doma za svetla.") : t("V pár krokoch pridáme cestu, zastávky a kedy vyraziť, aby ste boli doma za svetla.")}
        </p>
      </div>
      <div className={`flex flex-col gap-3 ${several ? "lg:grid lg:grid-cols-[minmax(0,1fr)_240px] lg:items-end lg:gap-5" : ""}`}>
        {several ? (
          // The rows follow the card's corners (12 px minus the 1 px border), so their hover outline isn't cut off.
          <ul className="flex flex-col divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)] [&>li:first-child_a]:rounded-t-[11px] [&>li:last-child_a]:rounded-b-[11px]">
            <RouteRows routes={routes} at={at} walks={walks} />
          </ul>
        ) : (
          <p className="font-data text-[17px]">
            {formatDuration(facts.walkMin)} · {formatKm(facts.distanceM, lang)} · +{facts.ascentM} m
          </p>
        )}
        {/* Phones have the same button fixed at the bottom of the screen already. */}
        <div className="hidden flex-col gap-1.5 lg:flex">
          <PlanStartButton />
          <span className="text-center text-[12.5px] text-[var(--muted)]">{t("5 krokov, plán si potom uložíte alebo pošlete")}</span>
        </div>
      </div>
    </section>
  );
}
