"use client";

import { pathFileFor } from "@/lib/customRoute";
import { useState } from "react";
import type { ReactNode } from "react";
import type { AlsoHere, RouteBrief } from "@/lib/tripSchema";
import type { RouteWalk } from "@/lib/walkFacts";
import { formatDuration } from "@/lib/format";
import { CustomRouteRows } from "@/components/CustomRouteRows";
import { useTripAccess } from "@/components/TripAccess";
import { hikeMinutes } from "@/lib/dayPlan";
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
  const { custom } = useTripAccess();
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
        custom ? (
          <>
            {custom.names?.length ? t("Body: {names}", { names: custom.names.slice(0, 3).join(" → ") }) : t("Vaša trasa")} ·{" "}
            <span className="font-data">{formatDuration(hikeMinutes(custom.min, withKids))}</span>
            {withKids ? ` · ${t("s deťmi")}` : ""}
          </>
        ) : (
        <>
          {routeNameIn(lang, routeLabel(current))} · <span className="font-data">{formatDuration(numbers[at].min)}</span>
          {withKids ? ` · ${t("s deťmi")}` : ""}
        </>
        )
      }
    >
      {/* The first decision of the step: the kids' pace changes every walk time below (Peter, 2026-11-12; first since 2026-11-13). */}
      <NoStartNote>{t("Časy trás platia od parkoviska, cestu k nemu bez štartu nepočítame.")}</NoStartNote>
      {map}
      {/* The step's choices in one card (Peter, 23 Dec 2026): with kids or not, then the routes, then the custom routes
          (saved ones and "+ Vlastná trasa"). The last row follows the card's corners (12 px minus the 1 px border). */}
      <div data-step-card className="flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)]">
        <div className="border-b border-[var(--border)] px-3 py-3">
          <KidsRow />
        </div>
        <ul className="flex flex-col divide-y divide-[var(--border)] [&>li:last-child_a]:rounded-b-[11px]">
          <RouteRows routes={routes} at={at} walks={walks} shown={shown} />
          {pathFileFor(place) && <CustomRouteRows page={place} here={slug} slugs={routes.map((r) => r.slug)} />}
        </ul>
      </div>
      <ShowMore kind="routes" hidden={routes.length - shown.length} open={all} onToggle={() => setAll((v) => !v)} />
      {/* The other ways to go, in one small card under the routes (Peter, 23 Dec 2026: the separate link and dropdown
          were too spacious). Custom routes will come in as a row of this card. */}
      <RouteMore slug={slug} alsoHere={alsoHere} />
    </PlanStep>
  );
}

/**
 * Under the routes, one card of plain rows: compare the routes on the map, and, folded, trips of other places that
 * walk by this goal (a backup for someone who didn't find the walk they're after: the walk round the top of Kamzík is
 * Posed's loop; Peter 9-10 Dec 2026, rows like the routes, inside a dropdown). Made compact on 23 Dec 2026 (Peter: both
 * looked too spacious). `extra` is where more ways to go come in as rows of their own, such as a custom route.
 */
export function RouteMore({ slug, alsoHere, extra }: { slug: string; alsoHere: AlsoHere[]; extra?: ReactNode }) {
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const row = "flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-[var(--segment-bg)]";
  return (
    <div data-route-more className="flex flex-col divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)]">
      {extra}
      <LangLink href={`/trasa/${slug}/cesty`} className={row}>
        <UiIcon name="map" size={16} className="text-[var(--accent)]" />
        <span className="font-semibold">{t("Porovnať na mape")}</span>
        <span aria-hidden="true" className="ml-auto text-[var(--muted)]">›</span>
      </LangLink>
      {alsoHere.length > 0 && (
        <div>
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`${row} cursor-pointer`}>
            <UiIcon name="pin" size={16} className="text-[var(--accent)]" />
            <span className="min-w-0 font-semibold">
              {t("Tadiaľto vedú aj iné výlety")} <span className="font-normal text-[var(--muted)]">({alsoHere.length})</span>
            </span>
            <UiIcon name="down" size={16} className={`ml-auto text-[var(--muted)] transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
          </button>
          {/* Rolls out like the other folded parts of the plan (components/Reveal.tsx; Peter, 10 Dec: "add an animation"). */}
          <Reveal open={open}>
            <ul className="flex flex-col divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--page-sunk)]">
              {alsoHere.map((o) => (
                <li key={o.slug}>
                  <LangLink href={`/trasa/${o.slug}`} className="flex min-h-11 items-center gap-2.5 py-2 pr-3 pl-[38px] hover:bg-[var(--segment-bg)]">
                    <span className="flex min-w-0 flex-col leading-snug">
                      <span className="text-sm font-bold">{o.name}</span>
                      {o.route_label ? <span className="text-xs text-[var(--muted)]">{routeNameIn(lang, o.route_label)}</span> : null}
                    </span>
                    <span className="font-data ml-auto shrink-0 text-[15px]">{formatDuration(o.duration_min)}</span>
                    <span aria-hidden="true" className="text-[var(--muted)]">›</span>
                  </LangLink>
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      )}
    </div>
  );
}
