"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { confirmPlanVisit } from "@/lib/confirmPlanVisit";
import { track } from "@/lib/analytics";
import { useLang, useT } from "@/lib/i18n";
import { useMyStars } from "@/lib/reviewed";
import { useSavedTrips } from "@/lib/savedTrips";
import { useTripSettings } from "@/lib/tripSettings";
import { nextPlan, planToAsk } from "@/lib/nextPlan";
import type { DestinationKind, GeoPoint, RouteBrief } from "@/lib/tripSchema";
import { addVisitByHand, fillPlace, routeTrip, useVisits, visitsAt } from "@/lib/visits";
import type { RouteWalk } from "@/lib/walkFacts";
import { whenLabel } from "@/lib/visitWhen";
import { ReviewSheet } from "@/components/ReviewSheet";
import type { RoutePickData } from "@/components/RoutePick";
import { VisitMark } from "@/components/VisitMark";
import { VisitSheet } from "@/components/VisitSheet";
import { PassedPlanAnswers } from "@/components/PassedPlanAnswers";
import { VisitsSheet } from "@/components/VisitsSheet";

const focus = "focus-visible:outline-2 focus-visible:outline-[var(--accent)]";
const rowClass = "flex min-h-10 items-center gap-2 text-[14.5px]";
/** The row's place: the last row of the plan card, under Save; `VisitLink` scrolls here. */
export const VISIT_CARD_ID = "navstevy";
/**
 * VisitLink asks the row to open its window itself when the row is not on the page shown: the plan card (and the row
 * in it) is hidden on the trip's own page, so the link scrolled to nothing (a tester, 24 Dec 2026).
 */
export const VISIT_OPEN_EVENT = "turuj:visit-open";
const card = "scroll-mt-[calc(64px+env(safe-area-inset-top))] border-t border-[var(--border)] pt-3 lg:scroll-mt-3";
const textLink = `-my-2 -mr-2 shrink-0 py-2 pr-2 pl-1 text-sm font-bold text-[var(--accent)] underline underline-offset-[3px] ${focus}`;

type Open = "ask" | "hand" | "list" | "review" | null;

/**
 * What the visited row and the line that points to it (VisitLink) both go by: the saved plan of this page, the
 * visits of this place, and whether to ask about a plan whose day has passed. `today` is "" until known.
 */
export function useVisitState(slug: string, place: string, routes: string[]) {
  const { trips, patch, patchRoute } = useSavedTrips();
  const { visits } = useVisits();
  const { today } = useTripSettings();
  // A route can hold several plans (C235): the one to ask about is the latest whose day has passed, else the nearest ahead.
  const own = trips.filter((x) => x.slug === slug);
  const passed = today ? planToAsk(own, today) : null;
  const saved = passed ?? (today ? nextPlan(own, today) : null) ?? own[0];
  const mine = visitsAt(visits, place, routes);
  const ask = !!today && !!saved && !saved.doneAt && !saved.skipAsk && saved.date < today;
  return { trips, patch, patchRoute, today, saved, mine, ask };
}

/**
 * The visited row, the last row of the plan card under Save (Peter, 27 Nov 2026: first tried as a card of its own,
 * then "better in the same card as the save trip button"; the line at the old place is VisitLink): asks about a plan
 * whose day has passed, shows the visits of this place, or offers "Boli sme tu" by hand. At a place with several
 * routes (`briefs`) the window also asks which route was walked, with this page's route picked. The row's frame is
 * part of this component so that nothing, not even an empty divider, shows before `today` is known.
 */
export function VisitRow({
  slug,
  name,
  place,
  route,
  routes,
  briefs,
  walks,
  goal,
}: {
  slug: string;
  name: string;
  place: string;
  /** The route of the page on screen. */
  route: string;
  /** The trip slugs of the place's routes (no loops). */
  routes: string[];
  /** The place's routes as step 1 lists them, loops included; one or none at a place with a single route. */
  briefs: RouteBrief[];
  walks: Record<string, RouteWalk>;
  goal: { kind: DestinationKind; name: string; location: GeoPoint };
}) {
  const { trips, patch, patchRoute, today, saved, mine, ask } = useVisitState(slug, place, routes);
  const reviewedMap = useMyStars();
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState<Open>(null);
  const routesKey = routes.join("|");

  useEffect(() => {
    fillPlace(place, routes);
    // routes is stable per page (keyed by its contents).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, routesKey]);

  const pick = useMemo<RoutePickData | undefined>(() => (briefs.length > 1 ? { routes: briefs, walks, current: route, goal } : undefined), [briefs, walks, route, goal]);
  // A review is about one route: the one of the latest visit when it is known, else this page's.
  const walked = mine.length ? routeTrip(mine[0].route) : "";
  const reviewSlug = walked && routes.includes(walked) ? walked : slug;
  const reviewed = !!trips.find((x) => x.slug === reviewSlug)?.reviewed || reviewedMap[reviewSlug] !== undefined;
  const close = () => setOpen(null);
  const hasVisits = mine.length > 0;

  useEffect(() => {
    const onOpen = () => setOpen(hasVisits ? "list" : "hand");
    window.addEventListener(VISIT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(VISIT_OPEN_EVENT, onOpen);
  }, [hasVisits]);

  // On <body>: the row can sit in a hidden card (the trip's own page) while its window is open.
  const dialogs = open && createPortal(
    <>
      {open === "ask" && saved && (
        <VisitSheet name={name} slug={slug} plan={{ date: saved.date }} reviewed={reviewed} onSave={(date) => confirmPlanVisit(saved, date, patch, "ask")} onClose={close} />
      )}
      {open === "hand" && (
        <VisitSheet
          name={name}
          slug={slug}
          reviewed={reviewed}
          pick={pick}
          preset={route}
          onSave={(date, picked) => {
            addVisitByHand({ slug: place, route: picked ?? route, name, date });
            track("trip_done", { trail: slug, how: "page" });
          }}
          onClose={close}
        />
      )}
      {open === "list" && <VisitsSheet visits={mine} name={name} slug={slug} place={place} route={route} pick={pick} reviewSlug={reviewSlug} reviewed={reviewed} onClose={close} />}
      {open === "review" && (
        <ReviewSheet
          slug={reviewSlug}
          name={name}
          onDone={(sent) => {
            if (sent) patchRoute(reviewSlug, { reviewed: true });
            close();
          }}
        />
      )}
    </>,
    document.body,
  );

  if (!today) return null;

  if (ask && saved) {
    // A plan whose day has passed (C229, Peter 26 Nov 2026): went, another day, or cancel, all three at once.
    return (
      <>
        <section id={VISIT_CARD_ID} aria-label={t("Vaše návštevy")} data-nosnippet className={`${card} flex flex-col gap-2.5 pb-1`}>
          <PassedPlanAnswers trip={saved} from="ask" here onWent={() => setOpen("ask")} />
        </section>
        {dialogs}
      </>
    );
  }

  if (mine.length > 0) {
    const latest = mine[0];
    const dated = latest.date !== "";
    const rate = mine.length === 1 && !reviewed;
    return (
      <>
        <section id={VISIT_CARD_ID} aria-label={t("Vaše návštevy")} data-nosnippet className={card}>
          <p className={rowClass}>
            <button type="button" aria-label={t("Vaše návštevy")} onClick={() => setOpen("list")} className={`flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left ${focus}`}>
              <VisitMark done />
              {/* Two pieces that never break inside: on a narrow phone "naposledy" and its date go to the second line together. */}
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                <span className="whitespace-nowrap">
                  <b>{t("Boli ste tu")}</b>
                  {mine.length > 1 && <span className="font-data text-[17px]"> {mine.length}×</span>}
                  {mine.length > 1 && dated && ","}
                </span>
                {dated && (
                  <span className="whitespace-nowrap">
                    {mine.length > 1 && `${t("naposledy")} `}
                    <span className="font-data text-[17px]">{whenLabel(latest.date, lang)}</span>
                  </span>
                )}
              </span>
            </button>
            <button type="button" onClick={() => setOpen(rate ? "review" : "list")} className={textLink}>
              {rate ? t("Ohodnotiť") : t("Upraviť")}
            </button>
          </p>
        </section>
        {dialogs}
      </>
    );
  }

  return (
    <>
      <section id={VISIT_CARD_ID} aria-label={t("Vaše návštevy")} data-nosnippet data-visit-offer className={card}>
          <p className={rowClass}>
          {/* One control across the row: the circle and the question open the window too. The button sits at the
              row's right end (Peter, 27 Nov 2026, under Save: "the boli sme tu button should be on the right"; on
              26 Nov, in the first card, he had it moved beside the question). */}
          <button type="button" onClick={() => setOpen("hand")} className={`group flex min-h-10 w-full items-center gap-2 rounded-full text-left ${focus}`}>
            <VisitMark done={false} />
            <span className="min-w-0">{t("Už ste tu niekedy boli?")}</span>
            <span className="ml-auto grid min-h-10 shrink-0 place-items-center rounded-full border border-[var(--accent)] px-4 text-sm font-bold text-[var(--accent)] group-hover:bg-[var(--accent-soft)]">
              {t("Boli sme tu")}
            </span>
          </button>
        </p>
      </section>
      {dialogs}
    </>
  );
}
