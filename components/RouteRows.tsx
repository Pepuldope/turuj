"use client";

import { useMemo, useState } from "react";
import { Reveal } from "@/components/Reveal";
import { formatDuration } from "@/lib/format";
import type { RouteBrief } from "@/lib/tripSchema";
import { useTripSettings } from "@/lib/tripSettings";
import { formatKm, isClearlyShorter, pickWalk, walkMinutes } from "@/lib/walkFacts";
import type { RouteWalk } from "@/lib/walkFacts";
import { useTripAccess } from "@/components/TripAccess";
import { focusOnMap } from "@/lib/mapFocus";
import { markRoutePicked } from "@/lib/planUi";
import { usePlanDay } from "@/lib/planDay";
import { routeNote } from "@/lib/routeNote";
import type { RouteNote } from "@/lib/routeNote";
import { UiIcon } from "@/components/UiIcon";
import { setHoveredRoute, useHoveredRoute } from "@/lib/routeHover";
import { BusOk, Dot, NoParkingChip, routeAccess, routeLabel } from "@/components/routeBits";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { routeNameIn } from "@/lib/lang";
import { useTownParam } from "@/components/TripBackLink";
import { swapRoute } from "@/components/CameFrom";
import { langPath } from "@/lib/lang";
import { VisitMark } from "@/components/VisitMark";
import { useWalkedRoutes } from "@/lib/visits";

/** The kind of main route, as said under its name when it is opened. */
const MAIN_KIND_WORD: Record<NonNullable<RouteBrief["main_kind"]>, string> = {
  "tam-a-spat": "Tam a späť",
  okruh: "Okruh",
  bus: "Autobusom",
  kombinacia: "Cieľ a niečo navyše",
};

export interface RouteNumbers {
  min: number;
  km: string;
  ascentM: number;
}

/**
 * Each route's walk as its own trip page counts it (lib/walkFacts.ts): from the default parking or
 * stop, at the group's pace. The route on screen (`current`, inside its trip page) takes the parking
 * or stop picked there, so its row says what the facts above say.
 */
export function useRouteNumbers(routes: RouteBrief[], walks: Record<string, RouteWalk>, current: string | null): RouteNumbers[] {
  const { travel, withKids } = useTripSettings();
  const { walk } = useTripAccess();
  const lang = useLang();
  // Memoised: the comparison map re-adds its pins when their lines change.
  return useMemo(
    () =>
      routes.map((r) => {
        const w = r.slug === current ? walk : pickWalk(walks[r.slug], travel === "transit", r.parking);
        return w
          ? { min: walkMinutes(w, withKids), km: formatKm(w.m, lang), ascentM: w.ascentM }
          : { min: r.duration_min, km: formatKm(r.distance_m, lang), ascentM: r.ascent_m };
      }),
    [routes, walks, current, walk, travel, withKids, lang]
  );
}

const PREFETCH_MAX = 6;

/** The routes as rows; the one under the pointer (here or on the map) gets an outline and lights up on the map. */
export function RouteRows({ routes, at, walks, shown }: { routes: RouteBrief[]; at: number; walks: Record<string, RouteWalk>; shown?: number[] }) {
  const hovered = useHoveredRoute();
  const town = useTownParam();
  const numbers = useRouteNumbers(routes, walks, routes[at]?.slug ?? null);
  const t = useT();
  const lang = useLang();
  const day = usePlanDay();
  // A check by the name of a route the visitor walked (Peter, 25 Nov 2026, C213).
  const walked = useWalkedRoutes();
  // The tapped row is marked at once; the new page (a server render) takes a moment and only then changes `at`.
  const [tapped, setTapped] = useState<{ slug: string; at: number } | null>(null);
  const picked = tapped && tapped.at === at ? tapped.slug : null;
  // A tap first opens the route's details and lights it on the map; "Vybrať túto trasu" in them picks it (Peter, 15-16 Dec 2026:
  // "when you click on one, it should unravel… while it is highlighted on the map… you can either choose it or pick a different one").
  const [open, setOpen] = useState<string | null>(null);
  const lit = (slug: string | null) => setHoveredRoute(slug && slug !== routes[at]?.slug ? slug : null);
  const fitRoute = (r: RouteBrief) => {
    const lons = r.up.map((p) => p[0]);
    const lats = r.up.map((p) => p[1]);
    if (r.up.length > 1) focusOnMap({ scope: "routes", location: { lat: lats[0], lon: lons[0] }, fit: [{ lat: Math.min(...lats), lon: Math.min(...lons) }, { lat: Math.max(...lats), lon: Math.max(...lons) }] });
  };
  const choose = (r: RouteBrief, i: number, el: HTMLElement) => {
    setHoveredRoute(null);
    setOpen(null);
    if (i !== at) setTapped({ slug: r.slug, at });
    if (i !== at) swapRoute(langPath(lang, `/trasa/${r.slug}`));
    // The page changes to that route's, the plan card stays as it is (lib/planUi.ts).
    markRoutePicked(r.slug, el.closest("section")?.getBoundingClientRect().top ?? 0);
    fitRoute(r);
  };
  // Pages of the sibling routes are loaded ahead (whole, not just their shell) while the list is open,
  // so a tap finds its page ready (a route switch hitched on the round trip). At most a handful.
  let ahead = 0;
  const hasMain = routes.some((r) => r.main_rank);
  // The extra rows roll out under "Zobraziť ďalšie" (Peter, 17 Nov), so every row is a Reveal that is open when it is shown.
  return routes.map((r, i) => (
    <Reveal as="li" key={r.slug} open={!shown || shown.includes(i)}>
      <LangLink
        // Opened from a town page, the town stays with the trip, so its back link still leads there (C170).
        href={`/trasa/${r.slug}${town ? `?z=${town.id}` : ""}`}
        // English copies of the other routes are not offered to search engines (noindex, lib/seo.ts): don't send them there.
        rel={lang === "en" && r.variant_of ? "nofollow" : undefined}
        prefetch={i !== at && ++ahead <= PREFETCH_MAX ? true : undefined}
        aria-current={(picked ? r.slug === picked : i === at) ? "page" : undefined}
        scroll={false}
        // Another route of the same trip takes this page's place: trying routes never piles up pages to go back through (Peter, 1 Dec 2026).
        replace
        // A mouse that drifts a few pixels between press and release starts dragging the link instead of
        // clicking it ("I hover instead of clicking", Peter, 2026-11-11): the rows are not draggable.
        draggable={false}
        // A real mouse only: iPhone Safari fires mouseenter on the first tap, and a tap that changes the page (outline,
        // map highlight) counts as a hover there, so it needed a second tap to open the route (Peter, 15 Nov, C173).
        onPointerEnter={(e) => e.pointerType === "mouse" && lit(r.slug)}
        onPointerLeave={(e) => e.pointerType === "mouse" && lit(open)}
        aria-expanded={open === r.slug}
        onClick={(e) => {
          // Routes with the new main-route data open their details first; older data keeps the one-tap switch.
          if (hasMain) {
            e.preventDefault();
            const next = open === r.slug ? null : r.slug;
            setOpen(next);
            lit(next);
            fitRoute(next ? r : routes[at]);
            return;
          }
          choose(r, i, e.currentTarget);
        }}
        className={`flex flex-col px-3 py-2 select-none outline-offset-[-2px] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${(picked ? r.slug === picked : i === at) ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--segment-bg)]"} ${
          hovered === r.slug ? "outline-2 outline-[var(--accent)] outline" : ""
        }`}
      >
        <span className="flex items-center gap-2.5">
        <Dot i={i} />
        <span className="flex min-w-0 flex-col leading-snug">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[15px] font-bold">
            {routeNameIn(lang, routeLabel(r))}
            {walked.has(r.slug) && (
              <>
                <VisitMark done />
                <span className="sr-only">{t("boli ste tu")}</span>
              </>
            )}
            {!r.parking && <NoParkingChip />}
          </span>
          <span className="text-[13px] text-[var(--muted)]">
            {t("štart {name}", { name: r.start_name })} · {r.parking ? t(routeAccess(r)) : <BusOk />}
          </span>
        </span>
        <span className="font-data ml-auto shrink-0 text-right text-[16px] leading-tight">
          {formatDuration(numbers[i].min)}
          <span className="block font-sans text-[12px] text-[var(--muted)]">
            {numbers[i].km} · +{numbers[i].ascentM} m
          </span>
        </span>
        </span>
        {/* Its own line under the row, so it has the full width (3 lines at 360 px beside the text). */}
          {/* The chosen day's light for this route's walk, not tied to a time: Kedy comes after this step (Peter, 2026-11-12). */}
          {day && !day.loading && day.plan && <DayNote note={routeNote(day.plan.sunrise, day.plan.sunset, numbers[i].min)} dayWord={day.dayWord} leadMs={day.leadMs} />}
      </LangLink>
      {hasMain && (
        <Reveal open={open === r.slug}>
          <div className="flex flex-col gap-2 px-3 pb-3 pl-[42px]">
            {r.main_why && <p className="text-[14px] leading-snug">{t(r.main_why)}</p>}
            <p className="text-[13px] text-[var(--muted)]">
              {r.main_kind ? `${t(MAIN_KIND_WORD[r.main_kind])} · ` : ""}
              {t("štart {name}", { name: r.start_name })}
              {r.transit ? ` · ${t("dá sa autobusom")}` : ""}
            </p>
            {i === at ? (
              <p className="text-[13px] font-bold text-[var(--ok)]">✓ {t("Táto trasa je vybraná")}</p>
            ) : (
              <LangLink
                href={`/trasa/${r.slug}${town ? `?z=${town.id}` : ""}`}
                rel={lang === "en" && r.variant_of ? "nofollow" : undefined}
                scroll={false}
                replace
                onClick={(e) => choose(r, i, e.currentTarget)}
                // The route list's row rules round only a row's outer corners: a pill all round here.
                style={{ borderRadius: 9999 }}
                className="flex min-h-11 w-full items-center justify-center rounded-full bg-[var(--accent)] px-4 text-[15px] font-bold text-white"
              >
                {t("Vybrať túto trasu")}
              </LangLink>
            )}
          </div>
        </Reveal>
      )}
    </Reveal>
  ));
}

/** "09:50" less the ride, to the 5 minutes before, as "7:25"; the time itself without one. */
function leaveBy(latestWalk: string, leadMs: number): string {
  const [h, m] = latestWalk.split(":").map(Number);
  const min = leadMs > 0 ? Math.floor((h * 60 + m - leadMs / 60000) / 5) * 5 : h * 60 + m;
  const at = Math.max(0, min);
  return `${Math.floor(at / 60)}:${String(at % 60).padStart(2, "0")}`;
}

/** One small note: the route needs an early start or is too long for the day (nothing when it fits). */
function DayNote({ note, dayWord, leadMs }: { note: RouteNote; dayWord: string; leadMs: number }) {
  const t = useT();
  // A route that fits the day says nothing (Peter, 2026-11-14): no note, no empty gap.
  if (note.kind === "ok") return null;
  // A note, not a warning (DESIGN-BRIEF §2, Peter 2026-11-12): plain muted text with a clock, no colour, no sign.
  return (
    <span className="mt-1.5 flex items-center gap-1 text-[12.5px] leading-tight text-[var(--muted)]">
      <UiIcon name="clock" size={14} />
      <span>
        {note.kind === "too-long" ? (
          t("na {day} pridlhá", { day: dayWord })
        ) : (
          <>
            {/* With a leg before the walk (a drive, the way to the stop) the note speaks the departure, like the Kedy step (Peter, 2026-11-13). */}
            {t(leadMs > 0 ? "dlhá · vyrazte do" : "dlhá · začnite do")}&nbsp;<span className="font-data">{leaveBy(note.latest, leadMs)}</span>
          </>
        )}
      </span>
    </span>
  );
}

/**
 * A clearly shorter way to the same place, said out loud above the (folded) route list: a 4 h main
 * route scared people off places with a short way up (Peter, 2026-10-23). By car, only routes with parking.
 */
export function ShorterRouteHint({ routes, at, walks }: { routes: RouteBrief[]; at: number; walks: Record<string, RouteWalk> }) {
  const { travel } = useTripSettings();
  const t = useT();
  const lang = useLang();
  const numbers = useRouteNumbers(routes, walks, routes[at]?.slug ?? null);
  const mine = numbers[at]?.min;
  let best = -1;
  routes.forEach((r, i) => {
    if (i === at || mine === undefined || (travel !== "transit" && !r.parking) || (travel === "transit" && !r.transit)) return;
    if (isClearlyShorter(numbers[i].min, mine) && (best < 0 || numbers[i].min < numbers[best].min)) best = i;
  });
  if (best < 0) return null;
  const r = routes[best];
  return (
    <LangLink
      href={`/trasa/${r.slug}`}
      scroll={false}
      replace
      onClick={() => swapRoute(langPath(lang, `/trasa/${r.slug}`))}
      className="flex items-center gap-3 rounded-[var(--radius-card)] border border-[var(--ok)] bg-[var(--ok-bg)] px-3.5 py-2.5 text-[var(--ok)]"
    >
      <Dot i={best} />
      <span className="flex min-w-0 flex-col">
        <span className="text-[15px] font-bold">{t("Dá sa aj kratšie: {t}", { t: formatDuration(numbers[best].min) })}</span>
        <span className="text-[13px]">
          {routeNameIn(lang, routeLabel(r))} · {t("štart {name}", { name: r.start_name })}
        </span>
      </span>
      <span aria-hidden className="ml-auto shrink-0 text-lg font-bold">
        ›
      </span>
    </LangLink>
  );
}
