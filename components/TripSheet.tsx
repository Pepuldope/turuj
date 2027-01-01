import Link from "next/link";
import { trailStops } from "@/lib/wayAhead";
import { primaryTrailhead, routeWalk, sunLocation } from "@/lib/data";
import { pickWalk, stopsByWalk } from "@/lib/walkFacts";
import { gpxUrlFor } from "@/lib/gpx";
import { GpxDownload } from "@/components/GpxDownload";
import {
  getAllTrips,
  getCarWalks,
  getRouteWalks,
  getTerrainBanner,
  getTownDrives,
  getTrip,
  getTripIndex,
  getTripPhoto,
  getPhotos,
  photoSource,
  withLoopRoutes,
  englishTripsAhead,
} from "@/lib/tripFiles";
import type { PlacePhoto } from "@/lib/tripFiles";
import { aboutTrip } from "@/lib/describeSk";
import { buildProfile } from "@/lib/tripProfile";
import { GOAL_LABEL, POI_LABEL } from "@/lib/format";
import { kindSvg } from "@/lib/kindIcons";
import { GOAL_COLOUR, POI_COLOUR, ROUTE_COLOURS } from "@/lib/palette";
import { seasonOf } from "@/lib/season";
import { SeasonScene } from "@/components/SeasonScene";
import { PoiList } from "@/components/PoiList";
import { StepMap } from "@/components/PlanStep";
import { ShorterRouteHint } from "@/components/RouteRows";
import { ClosureBanner } from "@/components/ClosureBanner";
import { isIndexedVariant, variantHeading } from "@/lib/variantTitles";
import { UiIcon } from "@/components/UiIcon";
import { NearbyTrips } from "@/components/NearbyTrips";
import { hubsOfTrip } from "@/lib/hubs";
import {
  nearestMainTrips,
  noYearlyClosure,
  withoutYearlyClosure,
} from "@/lib/nearbyTrips";
import { TripAnswers, TripHeaderFacts } from "@/components/TripAnswers";
import { TripGuide } from "@/components/TripGuide";
import { TripPlanner } from "@/components/TripPlanner";
import { TripReviews } from "@/components/TripReviews";
import { PlanRow } from "@/components/PlanRow";
import { VisitLink } from "@/components/VisitLink";
import { VisitRow } from "@/components/VisitRow";
import { SiteFooter } from "@/components/SiteFooter";
import { TripFacts } from "@/components/TripFacts";
import { TripMap } from "@/components/TripMap";
import type { OtherRoute } from "@/components/TripMap";
import { RoutesStep } from "@/components/RouteChoice";
import { PlanStarter } from "@/components/PlanStarter";
import { PlanStartButton } from "@/components/PlanStartButton";
import { TripAccessProvider } from "@/components/TripAccess";
import { JsonLd } from "@/components/JsonLd";
import { TrackEvent } from "@/components/TrackEvent";
import { TripSeenFlag } from "@/components/TripSeenFlag";
import { Here } from "@/components/CameFrom";
import { TripBackLink } from "@/components/TripBackLink";
import { OG_IMAGE, absoluteUrl } from "@/lib/site";
import type { RouteBrief, Town, TripDetail } from "@/lib/tripSchema";
import type { TrailDetail } from "@/lib/types";
import { LOOP_SUFFIX } from "@/lib/loopRoute";
import { nearestTown } from "@/lib/trips";
import { nearestOnPath } from "@/lib/geo";
import { townOf } from "@/lib/townNames";
import { langPath, regionIn, routeNameIn, tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { describeEn } from "@/lib/describeEn";
import { describeTripEn } from "@/lib/tripJsonLdEn";
import { markSigns } from "@/lib/markSigns";
import { isShortVisit, startLines, subtitle } from "@/lib/tripAnswers";
import { photoFocus } from "@/lib/photoFocus";
import { HeroPhoto } from "@/components/HeroPhoto";
import { IntroRow } from "@/components/IntroRow";
import {
  RouteLegend,
  SightCards,
  SightPhotos,
  pickSights,
} from "@/components/TripTour";
import { photoLicenseUrl } from "@/lib/photoLicense";
import { bannerScene, terrainKeyOf } from "@/lib/terrainScene";

/**
 * How many neighbours the "Ďalšie výlety v okolí" block holds in the HTML: the browser shows the first
 * four that are not closed today, the rest of the open ones behind "Zobraziť ďalšie …", and folds the
 * closed ones away (components/NearbyList.tsx, C183).
 */
const NEARBY_COUNT = 14;
/** Trips without a yearly closure the nearby list always has to offer (C70). */
const NEARBY_OPEN = 7;

/** A photo's address in full: Google wants https://…, the page's own photos are stored as /photos/…. */
const fullUrl = (u: string) => (/^https?:/.test(u) ? u : absoluteUrl(u));

/**
 * The photo as a schema.org ImageObject with the credit fields Google's image metadata reads (F17):
 * only for Commons photos. `license` is always set (lib/photoLicense.ts); author fields only when known. Others stay a bare URL.
 */
function photoImage(photo: PlacePhoto) {
  if (photoSource(photo) !== "Wikimedia Commons") return fullUrl(photo.url);
  return {
    "@type": "ImageObject",
    contentUrl: fullUrl(photo.url),
    license: photoLicenseUrl(photo),
    acquireLicensePage: photo.page,
    ...(photo.author
      ? {
          creditText: `${photo.author}, ${photo.license}, Wikimedia Commons`,
          creator: { "@type": "Person", name: photo.author },
        }
      : {}),
  };
}

/** schema.org data: the trail as a place to visit + breadcrumbs (all trips > the nearest town's page > this one). */
function trailJsonLd(
  detail: TrailDetail,
  photo: PlacePhoto | null,
  town: Town | null,
  lang: Lang,
  about: string[],
  enDescription: string | null,
  updated: string | null,
  mapName?: string,
) {
  const { trail } = detail;
  const url = absoluteUrl(langPath(lang, `/trasa/${trail.slug}`));
  const start = primaryTrailhead(detail)?.location;
  return {
    "@context": "https://schema.org",
    "@graph": [
      // dateModified belongs to the page (a Place has none): the day the trip data was built, never the day of the request.
      ...(updated
        ? [
            {
              "@type": "WebPage",
              "@id": `${url}#page`,
              url,
              name: trail.name,
              inLanguage: lang,
              dateModified: updated,
              mainEntity: { "@id": `${url}#trail` },
            },
          ]
        : []),
      {
        "@type": "TouristAttraction",
        "@id": `${url}#trail`,
        name: trail.name,
        // The map's name when the page uses the searched one (lib/searchNames.ts): "Mohyla generála M. R. Štefánika" for Bradlo.
        ...(mapName ? { alternateName: mapName } : {}),
        url,
        // The page's own "O výlete" text when there is one (Slovak pages); English pages get an English line from the trip data (F18), else the short line.
        ...(about.length
          ? { description: about.join(" ") }
          : enDescription
            ? { description: enDescription }
            : trail.description
              ? { description: trail.description }
              : {}),
        image: photo ? photoImage(photo) : absoluteUrl(OG_IMAGE.url),
        // Only when an entry fee is known; no known fee doesn't mean free.
        ...(detail.fees.some((f) => f.kind === "vstupne")
          ? { isAccessibleForFree: false }
          : {}),
        publicAccess: true,
        touristType: trail.family_friendly
          ? [tr(lang, "Rodiny s deťmi"), tr(lang, "Turisti")]
          : [tr(lang, "Turisti")],
        ...(start
          ? {
              geo: {
                "@type": "GeoCoordinates",
                latitude: start.lat,
                longitude: start.lon,
              },
            }
          : {}),
        containedInPlace: { "@type": "Country", name: tr(lang, "Slovensko") },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: tr(lang, "Výlety"),
            item: absoluteUrl(langPath(lang, "/")),
          },
          ...(town
            ? [
                {
                  "@type": "ListItem",
                  position: 2,
                  name: tr(lang, "Výlety v okolí {town}", {
                    town: townOf(lang, town.id, town.name),
                  }),
                  item: absoluteUrl(langPath(lang, `/vylety-z/${town.id}`)),
                },
              ]
            : []),
          {
            "@type": "ListItem",
            position: town ? 3 : 2,
            name: trail.name,
            item: url,
          },
        ],
      },
    ],
  };
}

/** A route as the route list names it, quoted inside a sentence: „Iným chodníkom“. */
function routeName(r: RouteBrief | undefined, lang: Lang): string {
  return lang === "en"
    ? `“${r?.route_label ? routeNameIn(lang, r.route_label) : tr(lang, "Hlavná cesta")}”`
    : `„${r?.route_label ?? "Hlavná cesta"}“`;
}

/** A second reason to go, from what the walk passes: a hut, a castle or a viewpoint. */
function secondGoal(
  detail: TrailDetail,
): "chata" | "hrad" | "vyhliadka" | null {
  const goal = detail.trail.goal;
  const kinds = new Set(
    detail.pois.filter((p) => p.detour_min === null).map((p) => p.kind),
  );
  for (const k of ["chata", "hrad", "vyhliadka"] as const)
    if (k !== goal && kinds.has(k)) return k;
  return null;
}

function Badge({
  colour,
  icon,
  children,
}: {
  colour: string;
  icon: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full py-1 pr-2.5 pl-1.5 text-[12.5px] font-bold text-white"
      style={{ background: `color-mix(in oklab, ${colour} 88%, #000)` }}
    >
      {/* Slightly deeper than the pin colour: white small text on it stays above 4.5:1. */}
      <span
        aria-hidden
        className="inline-flex"
        // Constant markup from lib/kindIcons.ts, no user data.
        dangerouslySetInnerHTML={{ __html: icon }}
      />
      {children}
    </span>
  );
}

/**
 * The trip page itself, for a route as it is (/trasa/<slug>) or walked as a loop, back down another
 * route from the same start (/trasa/<slug>/okruh, lib/loopRoute.ts).
 */
export async function TripSheet({
  trip,
  detail,
  loopBack,
  lang = "sk",
}: {
  trip: TripDetail;
  detail: TrailDetail;
  loopBack?: RouteBrief;
  lang?: Lang;
}) {
  const { trail, parkingLots, transitStops, closures, fees } = detail;
  const trailStart = primaryTrailhead(detail)?.location ?? null;
  const profile = buildProfile(trip);
  const sun = sunLocation(detail);
  const goal = trail.goal ?? "ine";
  const also = secondGoal(detail);
  const goalEle = trip?.destination.ele_m;
  const trailNumbers = {
    distance_m: trail.distance_m,
    ascent_m: trail.ascent_m,
    duration_min: trail.duration_min,
  };
  // Other routes to the same place: listed under the facts, drawn faint on the map. They come
  // with the trip's own file (the database row doesn't carry them), never from the whole index.
  // The trips of other places that pass the goal ("also_here") come the same way.
  const ownFile =
    trip.routes || !(trip.variant_of || trip.route_count)
      ? trip
      : ((await getTrip(trail.slug)) ?? trip);
  const baseRoutes = ownFile.routes ?? [];
  const alsoHere = ownFile.also_here ?? trip.also_here;
  // Loops (up one route, down another from the same start) are routes of their own in the list
  // and on the comparison map (lib/loopRoute.ts, Peter 2026-10-24).
  const routes =
    baseRoutes.length > 1 ? await withLoopRoutes(baseRoutes) : baseRoutes;
  // The address names the routes the file holds: a changed file is never read from yesterday's browser copy.
  const gpxUrl = gpxUrlFor(
    trail.gpx_path,
    (baseRoutes.length
      ? baseRoutes
      : [
          {
            slug: trail.slug,
            distance_m: trail.distance_m,
            duration_min: trail.duration_min,
          },
        ]
    ).flatMap((r) => [r.slug, r.distance_m, r.duration_min]),
  );
  const current = loopBack ? `${trail.slug}${LOOP_SUFFIX}` : trail.slug;
  const walks =
    routes.length > 1 ? await getRouteWalks(routes.map((r) => r.slug)) : {};
  // The place's photo from Wikimedia Commons, when there is one (Peter, 2026-10-22: photos on the planner).
  const photo = await getTripPhoto(
    trail.slug,
    trip.destination.osm,
    trip.variant_of,
  );
  // No photo: the real terrain around the place, drawn here at build time from data/terrain.json (C201), no extra request.
  const terrainKey = terrainKeyOf({
    destination: trip.destination,
    variant_of: trip.variant_of,
    slug: trail.slug,
  });
  const terrain = photo ? null : await getTerrainBanner(terrainKey);
  const terrainSvg = terrain
    ? bannerScene(terrainKey, terrain.kind, terrain.layers).svg
    : null;
  // The town page this trip belongs to: a link for people and search engines to more trips nearby.
  const town = nearestTown(trip.start.location);
  // "O výlete": a few sentences from this trip's own facts, Slovak pages only (lib/describeSk.ts).
  const about =
    lang === "sk" && !loopBack
      ? aboutTrip({
          trip,
          detail,
          town,
          driveMin: town
            ? ((await getTownDrives(town.id))[trail.slug] ?? null)
            : null,
          walk: pickWalk(routeWalk(detail), false, parkingLots.length > 0),
          routes,
        })
      : [];
  // The best-known places on the way, with their photos (phones' first page, components/TripTour.tsx).
  const photoMap = await getPhotos();
  const sights = pickSights(
    detail.pois,
    (p) => {
      const raw = trip.pois[Number(p.id.split(":poi:")[1])];
      return raw && raw.name === p.name ? raw.osm : null;
    },
    photoMap,
    trip.destination.name,
  );
  const description = loopBack
    ? tr(
        lang,
        "Okruh zo štartu {start}: hore po trase {up}, dole po trase {down}.",
        {
          start: trip.start.name,
          up: routeName(
            routes.find((r) => r.slug === trail.slug),
            lang,
          ),
          down: routeName(loopBack, lang),
        },
      )
    : lang === "en"
      ? describeEn(trail.description) // Generated from the map data; a hand-written one stays out.
      : trail.description;
  // A loop has no GPX file: its maps draw the line from the trip itself.
  // The points where the walk changes trail marking: a KST sign on the map at each.
  const marks = markSigns(trip);
  const loopLine = loopBack
    ? trip.path.map(([lon, lat]) => [lat, lon] as [number, number])
    : undefined;
  // The picked route keeps its colour from the route list and the comparison map (Peter, 2026-10-29);
  // the marking colours are on the signs. A place with one route keeps its marking colour.
  const ownIndex = routes.findIndex((r) => r.slug === current);
  const ownColour =
    routes.length > 1 && ownIndex >= 0
      ? ROUTE_COLOURS[ownIndex % ROUTE_COLOURS.length]
      : undefined;
  const others: OtherRoute[] = routes
    .map((r, i) => ({
      slug: r.slug,
      label: r.route_label ? routeNameIn(lang, r.route_label) : r.start_name,
      points: r.up.map(([lon, lat]) => [lat, lon] as [number, number]),
      colour: ROUTE_COLOURS[i % ROUTE_COLOURS.length],
      // Loops, and the routes this loop is made of, would draw their lines twice: only on hover.
      hoverOnly:
        r.slug.endsWith(LOOP_SUFFIX) ||
        r.slug === trail.slug ||
        r.slug === loopBack?.slug,
    }))
    .filter((r) => r.slug !== current);

  // Each plan step that is about a place has its own map on phones, framed on that choice (components/PlanStep.tsx).
  // One place's route pages share their maps: the map stays when another route is picked (lib/keptMap.ts).
  const placeKey = routes.length > 1 ? routes[0].slug : trail.slug;
  const mapProps = {
    detail,
    gpxUrl,
    path: loopLine,
    others,
    loop: trip.route === "okruh",
    marks,
    colour: ownColour,
    placeKey,
  };
  // Each place's nearest point on the walk, so the map can show the place together with the trail.
  const walkPoints = trip.path.map(([lon, lat]) => ({ lat, lon }));
  const near: Record<string, { lat: number; lon: number }> = {};
  for (const p of detail.pois) {
    const hit = nearestOnPath(walkPoints, p.location);
    if (hit) near[p.id] = hit.point;
  }
  const routeAt = Math.max(
    0,
    routes.findIndex((r) => r.slug === current),
  );

  // Named for the route, as the route list calls it, when the place has several.
  const ownLabel =
    routes.length > 1
      ? routes.find((r) => r.slug === trail.slug)?.route_label
      : null;
  const gpxName = ownLabel
    ? `${trail.name} (${routeNameIn(lang, ownLabel)})`
    : trail.name;

  // The question sections (lib/tripAnswers.ts): the main page of a place and its start pages, not the loop.
  const ownWalk = pickWalk(routeWalk(detail), false, parkingLots.length > 0);
  const own = {
    min: ownWalk?.min ?? trail.duration_min,
    m: ownWalk?.m ?? trail.distance_m,
    ascentM: ownWalk?.ascentM ?? trail.ascent_m,
  };
  // A loop is a walk of its own: the one line is the loop's numbers (the there-and-back routes are on the main page).
  const lines = loopBack
    ? [{ slug: current, label: trip.start.name, ...own, current: true }]
    : startLines(lang, routes, walks, {
        slug: trail.slug,
        startName: trip.start.name,
        walk: ownWalk,
        fallback: {
          min: trail.duration_min,
          m: trail.distance_m,
          ascentM: trail.ascent_m,
        },
      });
  // C53: the nearest other places as plain links (lib/nearbyTrips.ts). The index holds main routes only.
  const mains = await getAllTrips();
  const exclude = trip.variant_of ?? trail.slug;
  const nearest = nearestMainTrips(
    mains,
    trip.destination.location,
    exclude,
    NEARBY_COUNT,
  );
  // C70: in a closed area (Kriváň in winter) most neighbours carry a yearly closure. Add the nearest trips that have
  // none, so the list can always show NEARBY_OPEN alternatives. Date-independent: the client splits by today.
  const nearby =
    nearest.filter((n) => noYearlyClosure(n.trip)).length >= NEARBY_OPEN
      ? nearest
      : [
          ...new Map(
            [
              ...nearest,
              ...nearestMainTrips(
                withoutYearlyClosure(mains),
                trip.destination.location,
                exclude,
                NEARBY_OPEN,
              ),
            ].map((n) => [n.trip.slug, n]),
          ).values(),
        ].sort((a, b) => a.m - b.m);
  // C39: an indexed variant gets its own H1, "Kriváň z Troch Studničiek" (lib/variantTitles.ts).
  const h1 =
    !loopBack && lang === "sk" && isIndexedVariant(trip, mains)
      ? variantHeading(trail.name, trip.start.name, "").h1
      : trail.name;
  const nearbyWalks = await getCarWalks();
  const updated = (await getTripIndex()).generated_at.slice(0, 10) || null;

  return (
    <TripAccessProvider
      slug={trail.slug}
      parkingLots={parkingLots}
      transitStops={transitStops}
      trailStart={trailStart}
      trail={trailNumbers}
    >
      <main
        data-trip-main
        className="flex flex-1 flex-col bg-[var(--page-sunk)] lg:h-dvh lg:flex-none lg:flex-row lg:overflow-hidden"
      >
        <JsonLd
          data={trailJsonLd(
            detail,
            photo,
            town,
            lang,
            about,
            lang === "en" ? describeTripEn(trip, detail) : null,
            loopBack ? null : updated,
            (trip as { name_osm?: string }).name_osm,
          )}
        />
        <TrackEvent name="trip_open" data={{ trail: trail.slug }} />
        <TripSeenFlag />
        <div
          data-trip-col
          className="mx-auto flex w-full max-w-[640px] flex-col gap-6 px-4 pt-4 pb-6 max-lg:[&_p]:leading-[1.55] md:max-w-none md:px-6 md:max-lg:[&_p]:max-w-[75ch] lg:mx-0 lg:px-4 lg:gap-5 lg:w-[460px] lg:max-w-none lg:shrink-0 relative lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-y-contain"
        >
          <header
            className={`relative -mx-4 -mt-4 md:max-lg:-mx-6 flex ${photo ? "min-h-[280px]" : "min-h-[220px]"} shrink-0 flex-col justify-between sm:overflow-hidden sm:rounded-b-[24px] lg:overflow-visible lg:rounded-none`}
          >
            {photo ? (
              <>
                {/* Plain img, no cookies or referrer to Wikimedia (as on town tiles). */}
                {/* text-transparent: when Wikimedia refuses the photo, its alt text drew over the iPhone clock (night test 23 Dec 2026); screen readers still read it. */}
                <HeroPhoto
                  src={photo.url}
                  style={{ objectPosition: photoFocus(photo.url) }}
                  alt={trail.name}
                  decoding="async"
                  fetchPriority="high"
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer"
                  width={photo.w}
                  height={photo.h}
                  className="absolute inset-0 h-full w-full object-cover text-transparent"
                />
                <span
                  aria-hidden
                  className="absolute inset-0 bg-[linear-gradient(180deg,rgba(20,35,59,.25)_0%,rgba(20,35,59,0)_30%,rgba(20,35,59,0)_45%,rgba(20,35,59,.8)_100%)]"
                />
                <a
                  href={photo.page}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="absolute right-2 bottom-1 z-10 max-w-[60%] truncate text-[10px] text-white/80 no-underline [text-shadow:0_1px_2px_rgba(0,0,0,.7)]"
                >
                  {tr(lang, "Foto")}: {photo.author}, {photo.license},{" "}
                  {photoSource(photo)}
                </a>
              </>
            ) : terrainSvg ? (
              <>
                {/* Constant markup drawn by lib/terrainScene.ts from our own elevation data, no user data. */}
                <span
                  aria-hidden
                  className="absolute inset-0"
                  style={{ background: GOAL_COLOUR[goal] }}
                  dangerouslySetInnerHTML={{ __html: terrainSvg }}
                />
                <span
                  aria-hidden
                  className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,.25)_0%,rgba(0,0,0,0)_35%,rgba(0,0,0,.45)_100%)]"
                />
                <a
                  href="https://registry.opendata.aws/terrain-tiles/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="absolute right-2 bottom-1 z-10 max-w-[60%] truncate text-[10px] text-white/80 no-underline [text-shadow:0_1px_2px_rgba(0,0,0,.7)]"
                >
                  {tr(lang, "Výškové dáta")}: AWS Terrain Tiles (Mapzen)
                </a>
              </>
            ) : (
              <SeasonScene
                season={seasonOf(new Date())}
                width={460}
                height={220}
                seed={3}
                sunX={0.34}
                sunY={0.32}
                shade
                className="absolute inset-0 h-full w-full"
              />
            )}
            {/* Below the clock in the home-screen app, level with the round buttons of the top bar (TopBar pads them the same). */}
            <nav
              aria-label={tr(lang, "Navigácia")}
              className="relative flex items-center justify-between gap-2 px-4 pt-[calc(1rem+env(safe-area-inset-top))]"
            >
              <TripBackLink />
              <Here label={h1} />
            </nav>
            {/* pt-4: a two-line name grows the header and the pill used to touch the back button (Peter, 15 Nov, C166). */}
            {/* pb-6 under a terrain picture: its credit line gets a strip of its own below the "send a photo" link. */}
            <div
              className={`relative flex flex-col gap-1.5 px-4 pt-4 ${terrainSvg ? "pb-6" : "pb-3.5"} text-white`}
            >
              <div className="flex flex-wrap gap-1.5">
                <Badge colour={GOAL_COLOUR[goal]} icon={kindSvg(goal, 16)}>
                  {tr(lang, GOAL_LABEL[goal])}
                  {/* Peter: always the height, said as height ("277 m" alone read like a distance). */}
                  {goalEle
                    ? ` · ${tr(lang, "{m} m n. m.", { m: goalEle })}`
                    : ""}
                </Badge>
                {also && (
                  <Badge colour={POI_COLOUR[also]} icon={kindSvg(also, 16)}>
                    {tr(lang, "{kind} na trase", {
                      kind: tr(lang, POI_LABEL[also]),
                    })}
                  </Badge>
                )}
              </div>
              <h1
                className={`${h1.length > 30 ? "text-[1.85rem]" : "text-[2.4rem]"} font-display break-words leading-none font-bold tracking-tight [text-shadow:0_1px_3px_rgba(0,0,0,.45),0_1px_14px_rgba(0,0,0,.3)]`}
              >
                {h1}
              </h1>
              {!loopBack && (
                <p className="text-[15px] leading-tight font-bold [text-shadow:0_1px_2px_rgba(0,0,0,.6),0_0_10px_rgba(0,0,0,.45)]">
                  {subtitle(
                    lang,
                    trail.name,
                    trip.destination.kind,
                    isShortVisit(
                      trip.destination.kind,
                      ownWalk?.min ?? trail.duration_min,
                    ),
                  )}
                </p>
              )}
              <p className="text-[13.5px] font-semibold [text-shadow:0_1px_2px_rgba(0,0,0,.6),0_0_10px_rgba(0,0,0,.45)]">
                {[
                  trail.region_name ? regionIn(lang, trail.region_name) : null,
                  trip
                    ? tr(lang, "štart {name}", { name: trip.start.name })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {/* No photo of this place yet (C192, Peter 21 Nov): ask for one; the photo page puts this trip into the e-mail. */}
              {!photo && (
                <a
                  href={`${langPath(lang, "/poslat-fotku")}?vylet=${encodeURIComponent(trail.slug)}`}
                  rel="nofollow"
                  data-umami-event="photo_ask_open"
                  className="inline-flex w-fit items-center gap-1.5 text-[12.5px] font-semibold text-white underline decoration-white/60 underline-offset-2 [text-shadow:0_1px_2px_rgba(0,0,0,.6),0_0_10px_rgba(0,0,0,.45)]"
                >
                  <UiIcon name="camera" size={14} />
                  {tr(lang, "Máte odtiaľto fotku? Pošlite nám ju.")}
                </a>
              )}
            </div>
          </header>

          <TripPlanner
            tanap={trail.region_name === "Tatry"}
            slug={trail.slug}
            name={trail.name}
            difficulty={trail.difficulty}
            familyFriendly={trail.family_friendly}
            facts={{
              distanceM: trail.distance_m,
              walkMin: trail.duration_min,
              ascentM: trail.ascent_m,
            }}
            sun={sun}
            goal={{
              lat: trip.destination.location.lat,
              lon: trip.destination.location.lon,
              ele: trip.destination.ele_m,
              name: trip.destination.name,
            }}
            profile={profile}
            gpxUrl={gpxUrl}
            // A visible action of the "Navigácia a zdieľanie" card (still in the server HTML: the link is a plain anchor).
            gpxAction={
              gpxUrl ? (
                <GpxDownload gpxUrl={gpxUrl} slug={trail.slug} name={gpxName} />
              ) : null
            }
            bbox={trail.bbox}
            place={trip.variant_of ?? trail.slug}
            route={current}
            closures={closures}
            hasPlaces={detail.pois.length > 0}
            routeCount={routes.length}
            routeName={
              routes.length > 1
                ? ownLabel
                  ? routeNameIn(lang, ownLabel)
                  : tr(lang, "Hlavná cesta")
                : null
            }
            // Kadiaľ pôjdete is the first step since 2026-11-12 (TripPlanner numbers the others from it).
            routesStep={
              routes.length > 1 ? (
                <RoutesStep
                  key="routes-step"
                  n={1}
                  slug={current}
                  routes={routes}
                  walks={walks}
                  alsoHere={alsoHere}
                  map={<StepMap key="routes" {...mapProps} focus="routes" />}
                />
              ) : null
            }
            accessMap={<StepMap key="access" {...mapProps} focus="access" />}
            placesMap={
              detail.pois.length > 0 ? (
                <StepMap key="places" {...mapProps} focus="places" />
              ) : null
            }
            dayMap={
              <StepMap key="day" {...mapProps} focus="day" always joined />
            }
            places={
              <PoiList
                key="places-list"
                pois={detail.pois}
                slug={trail.slug}
                loop={trip.route === "okruh"}
                near={near}
              />
            }
            starter={
              <PlanStarter
                key="plan-starter"
                routes={routes}
                at={Math.max(0, ownIndex)}
                walks={walks}
                facts={{
                  distanceM: trail.distance_m,
                  ascentM: trail.ascent_m,
                  walkMin: trail.duration_min,
                }}
              />
            }
            intro={
              <>
                {/* Peter, 18 Dec 2026 12:02: pictures of the place first, then what the place is, then our routes and what
                    they pass. The big photo above is the goal's; these are the places around it. */}
                {/* On a computer: at most two, filling the left half's width; one is smaller and centred (Peter, 23 Dec 2026). */}
                <div data-intro-photos>
                  <SightPhotos sights={sights} lang={lang} />
                </div>
                {/* 17 Dec 2026 (Peter): the first page carries the trip's story, open, for people and search engines; the one-line description only where there is none.
                    18 Dec 2026 (Peter, design "photos, text, map, text, sights"): on phones the story is split around the pictures. */}
                {about.length > 0 ? (
                  // Wrapped: "Váš deň" shows the intro's [data-trip-about] blocks through their parents (globals.css).
                  <div>
                    <div
                      data-trip-about
                      className="flex flex-col gap-2 text-[15px] leading-relaxed"
                    >
                      <p>{about[0]}</p>
                    </div>
                  </div>
                ) : (
                  description && (
                    <p className="text-sm text-[var(--muted)]">{description}</p>
                  )
                )}
                {/* Phones: the trip on a map, every route in its colour, and which colour is which (Peter, 18 Dec 2026: the first page was a wall of text). */}
                <div data-info-map className="flex flex-col gap-2 lg:hidden">
                  <StepMap key="info" {...mapProps} focus="routes" plain />
                  <RouteLegend
                    routes={routes}
                    lang={lang}
                    loopSuffix={LOOP_SUFFIX}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <TripFacts
                    loop={trip.route === "okruh"}
                    difficulty={trail.difficulty}
                    familyFriendly={trail.family_friendly}
                  />
                  {about.length > 1 && (
                    <div
                      data-trip-about
                      className="flex flex-col gap-2 text-[15px] leading-relaxed"
                    >
                      {about.slice(1).map((p) => (
                        <p key={p}>{p}</p>
                      ))}
                    </div>
                  )}
                  <TripReviews slug={trail.slug} />
                  <PlanRow slug={trail.slug} />
                  <VisitLink
                    slug={trail.slug}
                    place={trip.variant_of ?? trail.slug}
                    routes={
                      routes.length
                        ? routes
                            .map((r) => r.slug)
                            .filter((r) => !r.endsWith(LOOP_SUFFIX))
                        : [trail.slug]
                    }
                  />
                </div>
                <SightCards sights={sights} lang={lang} />
                {routes.length > 1 && (
                  <ShorterRouteHint
                    routes={routes}
                    at={routeAt}
                    walks={walks}
                  />
                )}
                {!loopBack && (
                  <TripHeaderFacts
                    lang={lang}
                    walk={ownWalk}
                    starts={[...new Set(lines.map((l) => l.label))]}
                    parking={parkingLots[0] ?? null}
                    stops={stopsByWalk(transitStops)}
                    closures={closures}
                    updated={updated}
                    only="closure"
                  />
                )}
                {/* Closed (red) or "Stav chodníka neoverený" (grey): both sit up here under the facts, above Save and Navigate. The closure rule itself is in the "Uzávery a poplatky" section below. */}
                <ClosureBanner
                  closures={closures}
                  region={trail.region_name}
                  nearbyHref={nearby.length > 0 ? "#ine-vylety" : "/"}
                />
              </>
            }
            visit={
              <>
                <VisitRow
                  slug={trail.slug}
                  name={trail.name}
                  place={trip.variant_of ?? trail.slug}
                  route={current}
                  routes={
                    routes.length
                      ? routes
                          .map((r) => r.slug)
                          .filter((r) => !r.endsWith(LOOP_SUFFIX))
                      : [trail.slug]
                  }
                  briefs={routes}
                  walks={walks}
                  goal={{
                    kind: goal,
                    name: trip.destination.name,
                    location: trip.destination.location,
                  }}
                />
                {/* The way back to the intro page from Váš deň (Peter's pick H2, 1 Jan 2027). */}
                <IntroRow photo={photo?.url} />
              </>
            }
            outro={
              <>
                {/* The hand-written place guide, where one exists (C41 D1): above the question rows, read as the page's own text. */}
                <TripGuide
                  lang={lang}
                  place={trip.variant_of ?? trail.slug}
                  name={trail.name}
                  kind={trip.destination.kind}
                />
                <TripAnswers
                  lang={lang}
                  name={trail.name}
                  kind={trip.destination.kind}
                  startName={trip.start.name}
                  lines={lines}
                  loop={trip.route === "okruh"}
                  parking={parkingLots[0] ?? null}
                  stops={stopsByWalk(transitStops)}
                  closures={closures}
                  fees={fees}
                  sunAt={sun}
                  walkMin={ownWalk?.min ?? trail.duration_min}
                  pois={detail.pois}
                  terrain={{
                    path: trip.path,
                    marking_runs: trip.marking_runs,
                    route: trip.route,
                    ascent_m: trip.ascent_m,
                    max_ele_m: trip.max_ele_m,
                    goal_ele_m: trip.destination.ele_m ?? null,
                    difficulty: trail.difficulty,
                    marked_share: trip.marked_share,
                  }}
                  familyFriendly={trail.family_friendly}
                  about={
                    [] /* shown open at the top since 17 Dec 2026, not twice */
                  }
                  region={trail.region_name}
                />
              </>
            }
            trail={{
              path: trip.path.map(([lon, lat, ele]) => [
                +lon.toFixed(5),
                +lat.toFixed(5),
                ele === null ? null : Math.round(ele),
              ]),
              marking_runs: trip.marking_runs,
              turnaround_index: trip.turnaround_index,
              route: trip.route,
              duration_min: trip.duration_min,
              goal: trip.destination.name,
              bbox: trail.bbox,
              stops: trailStops(trip.pois, trip.destination.name),
            }}
            walk={{
              points: trip.path.map(([lon, lat]) => [
                +lat.toFixed(5),
                +lon.toFixed(5),
              ]),
              loop: trip.route === "okruh",
            }}
          />

          {/* Other trips and links: under the planner card on the right on a computer (Peter, 23 Dec 2026 evening). */}
          <div data-trip-more className="contents">
            <NearbyTrips
              lang={lang}
              items={nearby}
              walks={nearbyWalks}
              offered={lang === "en" ? await englishTripsAhead() : undefined}
            />

            {town && (
              // Its own card, so it reads as another place to go and not as more of the list above.
              <Link
                href={langPath(lang, `/vylety-z/${town.id}`)}
                className="accent-on-sunk mt-2 flex min-h-14 items-center gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--card-bg)] px-4 py-3 text-base font-semibold hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <UiIcon name="pin" size={18} />
                <span className="min-w-0 flex-1 leading-snug">
                  {tr(lang, "Ďalšie výlety okolo {town}", {
                    town: townOf(lang, town.id, town.name),
                  })}
                </span>
                <UiIcon name="chev" size={16} />
              </Link>
            )}

            {/* C250: the hub pages this trip is listed on (Slovak only, the hubs have no English copy). */}
            {lang === "sk" && hubsOfTrip(trip).length > 0 && (
              <nav
                aria-label="Podobné výlety"
                className="mt-2 flex flex-wrap gap-2 text-sm"
              >
                {hubsOfTrip(trip).map((h) => (
                  <Link
                    key={h.path}
                    href={h.path}
                    className="rounded-full border border-[var(--border)] bg-[var(--card-bg)] px-3 py-1.5 font-semibold hover:border-[var(--accent)]"
                  >
                    {h.label}
                  </Link>
                ))}
              </nav>
            )}

            {/* C2: something wrong on this trip (closed trail, car park, photo) goes straight to us. */}
            <Link
              href={langPath(
                lang,
                `/nahlasit-chybu?vylet=${trail.slug}&nazov=${encodeURIComponent(trail.name)}`,
              )}
              rel="nofollow"
              className="w-fit text-sm text-[var(--muted)] underline"
            >
              {tr(lang, "Nesedí tu niečo? Nahlásiť chybu")}
            </Link>
          </div>

          <SiteFooter sunk />
        </div>

        {/* Computers (Peter's picks A + A, 23 Dec 2026, design AGBpZnXXY1u8z43Lkj1RpY): on the trip's own page the map is a
            card beside the text, with the routes' colours and "Naplánovať výlet" under it; on a step page it fills the
            screen beside the step column (app/globals.css, data-plan-page). */}
        <div
          data-map-pane
          className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-1 lg:flex-col lg:border-l lg:border-[var(--border)]"
        >
          {/* One box only for the intro's card: it is what sticks, so it stops at the end of the text column and never
              runs down over the footer (a sticky item rides to the end of its parent; Peter, 23 Dec 2026). */}
          <div data-map-card className="contents">
            {/* The trip's own page on a computer: map and "Naplánujte si výlet" in one card, photos under it. On a step
                page both wrappers are "contents" and the extras are hidden, so the map fills the pane. */}
            <div data-side-card className="contents">
              {/* The intro's main action, first in the card (Peter, 24 Dec 2026): shown only on the trip's own page on a computer. */}
              <div data-intro-start className="hidden">
                <PlanStartButton big />
              </div>
              <div data-map-box className="relative min-h-0 flex-1">
                <TripMap
                  detail={detail}
                  gpxUrl={gpxUrl}
                  path={loopLine}
                  others={others}
                  loop={trip.route === "okruh"}
                  marks={marks}
                  colour={ownColour}
                  placeKey={placeKey}
                />
              </div>
              <PlanStarter
                side
                routes={routes}
                at={Math.max(0, ownIndex)}
                walks={walks}
                facts={{
                  distanceM: trail.distance_m,
                  ascentM: trail.ascent_m,
                  walkMin: trail.duration_min,
                }}
              />
            </div>
          </div>
        </div>
      </main>
    </TripAccessProvider>
  );
}
