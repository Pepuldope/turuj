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
  side = false,
}: {
  routes: RouteBrief[];
  /** The route on this page, in `routes`. */
  at: number;
  walks: Record<string, RouteWalk>;
  /** A place with one route: its numbers, said in one line instead of a list. */
  facts: { distanceM: number; ascentM: number; walkMin: number };
  /** In the computer's right-hand card under the map: no card of its own. */
  side?: boolean;
}) {
  const t = useT();
  const lang = useLang();
  const several = routes.length > 1;
  return (
    <section data-plan-starter aria-label={t("Naplánujte si výlet")} className={side ? "hidden flex-col gap-3" : "flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--card-edge)] bg-[var(--card-bg)] p-4 shadow-[var(--shadow-card)] lg:p-5"}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-[1.35rem] leading-tight font-extrabold">{t("Naplánujte si výlet")}</h2>
          <p className="text-[14px] leading-snug text-[var(--muted)]">
            {several ? t("Vyberte trasu. V ďalších krokoch pridáme cestu, zastávky a kedy vyraziť, aby ste boli doma za svetla.") : t("V pár krokoch pridáme cestu, zastávky a kedy vyraziť, aby ste boli doma za svetla.")}
          </p>
        </div>
        {/* On a computer the card's big "Naplánovať výlet" sits above the map (TripSheet, data-intro-start); phones have
            it fixed at the bottom of the screen. Only the starter outside the side card keeps a button by its heading. */}
        {side ? null : (
          <div className="hidden w-[220px] shrink-0 lg:block">
            <PlanStartButton />
          </div>
        )}
      </div>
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
    </section>
  );
}
