"use client";

import { pathFileFor } from "@/lib/customRoute";
import { useState } from "react";
import type { ReactNode } from "react";
import type { AlsoHere, RouteBrief } from "@/lib/tripSchema";
import type { RouteWalk } from "@/lib/walkFacts";
import { formatDuration } from "@/lib/format";
import { KidsRow } from "@/components/FilterChips";
import { NoStartNote } from "@/components/PlanStartAsk";
import { PlanStep } from "@/components/PlanStep";
import { Reveal } from "@/components/Reveal";
import { RouteRows, useRouteNumbers } from "@/components/RouteRows";
import { routeLabel } from "@/components/routeBits";
import { ShowMore, shownRows } from "@/components/ShowMore";
import { UiIcon } from "@/components/UiIcon";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { routeNameIn } from "@/lib/lang";
import { useTripSettings } from "@/lib/tripSettings";

interface Props {
  /** The step's number in the plan. */
  n: number;
  /** The trip on screen. */
  slug: string;
  /** The main route first, then the others (the trip file's "routes"). */
  routes: RouteBrief[];
  /** Each route's walk from its default parking and stop (lib/tripFiles.ts getRouteWalks). */
  walks: Record<string, RouteWalk>;
  /** The step's own map (phones), drawn above the list. */
  map: ReactNode;
  /** Other places' trips that walk by this goal (the trip file's "also_here"). */
  alsoHere?: AlsoHere[];
}

/**
 * "Kadiaľ pôjdete": most places have more than one marked route. The page shows the main one (the
 * start most people use); here you switch to another. A trip with a single route has no such choice
 * and doesn't render this (TripPlanner says the one route as plain info). Folded, it names the
 * route on screen and its walk; it links to the map comparison.
 */
/**
 * Whether a place's route list was unfolded. Switching routes loads another route's page, which mounts this
 * step anew; kept here (per place, for this visit) so the list stays open (Peter, 2026-11-12). Module state, not
 * storage: a fresh page load starts folded on server and client alike.
 */
const unfolded = new Set<string>();

export function RoutesStep({ n, slug, routes, walks, map, alsoHere = [] }: Props) {
  const t = useT();
  const lang = useLang();
  const { withKids } = useTripSettings();
  const at = Math.max(0, routes.findIndex((r) => r.slug === slug));
  const numbers = useRouteNumbers(routes, walks, routes[at]?.slug ?? null);
  const place = routes[0]?.slug ?? slug;
  const [all, setAllState] = useState(() => unfolded.has(place));
  const setAll = (next: (v: boolean) => boolean) =>
    setAllState((v) => {
      const on = next(v);
      if (on) unfolded.add(place);
      else unfolded.delete(place);
      return on;
    });
  if (routes.length < 2) return null;
  const current = routes[at];
  const shown = shownRows(routes.length, all, [at]);

  return (
    <PlanStep
      id="route"
      n={n}
      title={t("Kadiaľ pôjdete")}
      icon="boot"
      summary={
        <>
          {routeNameIn(lang, routeLabel(current))} · <span className="font-data">{formatDuration(numbers[at].min)}</span>
          {withKids ? ` · ${t("s deťmi")}` : ""}
        </>
      }
    >
      {/* The first decision of the step: the kids' pace changes every walk time below (Peter, 2026-11-12; first since 2026-11-13). */}
      <KidsRow boxed />
      <NoStartNote>{t("Časy trás platia od parkoviska, cestu k nemu bez štartu nepočítame.")}</NoStartNote>
      {map}
      {/* The first and last rows follow the list's corners (12 px card minus the 1 px border), so their hover outline isn't cut off. */}
      <ul className="flex flex-col divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)] [&>li:first-child_a]:rounded-t-[11px] [&>li:last-child_a]:rounded-b-[11px]">
        <RouteRows routes={routes} at={at} walks={walks} shown={shown} />
      </ul>
      <div className="flex flex-col gap-1">
        <ShowMore kind="routes" hidden={routes.length - shown.length} open={all} onToggle={() => setAll((v) => !v)} />
        {pathFileFor(slug) && (
          <LangLink
            href={`/trasa/${slug}/vlastna`}
            className="flex min-h-12 items-center gap-3 rounded-xl border border-dashed border-[#7b3fb0] px-3 py-2 text-[#7b3fb0]"
          >
            <span aria-hidden className="text-xl font-extrabold">+</span>
            <span className="flex flex-1 flex-col">
              <span className="text-[15px] font-bold">{t("Vlastná trasa")}</span>
              <span className="text-xs text-[var(--muted)]">{t("Vyberte si miesta na mape a Túruj z nich spraví okruh")}</span>
            </span>
            <span aria-hidden>›</span>
          </LangLink>
        )}
        <LangLink href={`/trasa/${slug}/cesty`} className="flex min-h-10 w-fit self-end items-center gap-1.5 text-sm font-bold whitespace-nowrap text-[var(--accent)]">
          {t("Porovnať na mape")} ›
        </LangLink>
      </div>
      <AlsoHereList trips={alsoHere} />
    </PlanStep>
  );
}

/**
 * Under the routes, folded: trips of other places that walk by this goal. A backup for someone who didn't find
 * the walk they're after (the walk round the top of Kamzík is Posed's loop), so one quiet line until opened
 * (Peter, 2026-12-09/10: "didn't find the right route? Switch to this trip"; "a dropdown, it should not take much space";
 * picked design A, rows like the routes, inside the dropdown).
 */
export function AlsoHereList({ trips }: { trips: AlsoHere[] }) {
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  if (!trips.length) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 items-center justify-between gap-3 text-left text-[15px] font-bold"
      >
        <span>
          {t("Tadiaľto vedú aj iné výlety")} <span className="font-normal text-[var(--muted)]">({trips.length})</span>
        </span>
        <span className="shrink-0 text-sm text-[var(--accent)]">{open ? `${t("Skryť")} ▴` : `${t("Ukázať")} ▾`}</span>
      </button>
      {/* Rolls out like the other folded parts of the plan (components/Reveal.tsx; Peter, 10 Dec: "add an animation"). */}
      <Reveal open={open}>
        <div className="flex flex-col gap-2 pb-1">
          <p className="text-[13px] text-[var(--muted)]">{t("Ťuknutím otvoríte celý výlet.")}</p>
          <ul className="flex flex-col divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)]">
            {trips.map((o) => (
              <li key={o.slug}>
                <LangLink href={`/trasa/${o.slug}`} className="flex min-h-11 items-center gap-2.5 px-3 py-2 hover:bg-[var(--segment-bg)]">
                  <UiIcon name="pin" className="text-[var(--accent)]" />
                  <span className="flex min-w-0 flex-col leading-snug">
                    <span className="text-[15px] font-bold">{o.name}</span>
                    {o.route_label ? <span className="text-[13px] text-[var(--muted)]">{routeNameIn(lang, o.route_label)}</span> : null}
                  </span>
                  <span className="font-data ml-auto shrink-0 text-[16px]">{formatDuration(o.duration_min)}</span>
                  <span aria-hidden="true" className="text-[var(--muted)]">›</span>
                </LangLink>
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
    </div>
  );
}
