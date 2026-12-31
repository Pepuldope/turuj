"use client";

import { useModalFocus } from "@/lib/dialogFocus";
import { startTransition, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Difficulty, LatLng, TrailDetail } from "@/lib/types";
import { driveDestination, longerFit, nearestStop, realMatchesFirst, primaryTrailhead, routeWalk, sunLocation, trailDetailFrom } from "@/lib/data";
import { formatKm, pickWalk, walkMinutes } from "@/lib/walkFacts";
import { activeClosures, closedLine } from "@/lib/closures";
import { hikeMinutes } from "@/lib/dayPlan";
import { addDaysIso, dayFit, dayInSentence, isoDate } from "@/lib/days";
import { TOWN_EXACT_KM, quickDriveMin, transitMinutes } from "@/lib/drive";
import { DIFFICULTY_LABEL, GOAL_LABEL, GOAL_PLURAL, formatDurationShort } from "@/lib/format";
import { kindSvg } from "@/lib/kindIcons";
import { GOAL_COLOUR, POPULARITY_RAMP } from "@/lib/palette";
import { LAND, seasonOf, seeded } from "@/lib/season";
import type { DestinationKind } from "@/lib/tripSchema";
import { unpackList } from "@/lib/packedList";
import type { PackedList } from "@/lib/packedList";
import { getTowns, summaryFromList } from "@/lib/trips";
import { haversineM } from "@/lib/geo";
import { plain, preparePlaces, searchPlaces } from "@/lib/placeSearch";
import { fuzzyScore } from "@/lib/fuzzy";
import type { PlaceSearch, SearchIndexFile } from "@/lib/placeSearch";
import { useTripSettings, useOwnDay } from "@/lib/tripSettings";
import { knownDriveMin, useStartDrives, useTownDrives } from "@/lib/useDriveRoute";
import { clearAllStops } from "@/lib/tripStops";
import { smoothScroll } from "@/lib/motion";
import { usePresence } from "@/lib/usePresence";
import { useUserLocation } from "@/lib/userLocation";
import { Reveal } from "@/components/Reveal";
import { HomeChips } from "@/components/FilterChips";
import { MapExpandButton } from "@/components/MapExpandButton";
import { SeasonScene } from "@/components/SeasonScene";
import { PullSky, SunPull } from "@/components/SunPull";
import { UiIcon } from "@/components/UiIcon";
import { AppBar } from "@/components/AppBar";
import { useHideTabBar } from "@/lib/tabBar";
import { SiteFooter } from "@/components/SiteFooter";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { track, trackListEmpty } from "@/lib/analytics";
import { townFrom } from "@/lib/townNames";
import { startTown } from "@/lib/links";
import { genitiveFrom } from "@/lib/slovakCase";
import { suggestTowns } from "@/lib/townSuggest";
import { decimal, regionIn } from "@/lib/lang";
import { StartChip } from "@/components/StartChip";
import { NextPlanStrip } from "@/components/NextPlanStrip";
import { showSettledHome } from "@/lib/homeSettle";
import { AllTripsLink, KnownTripsStrip } from "@/components/KnownTripsStrip";
import { useVisitedTrips } from "@/lib/visits";
import { TownButton } from "@/components/TownButton";
import { CardVisitMark, TripCard } from "@/components/TripCard";
import type { TripCardItem } from "@/components/TripCard";
import { BrowseMap } from "@/components/BrowseMap";
import type { BrowseArea, BrowseTrip, MapFocus, MapView } from "@/components/BrowseMap";
import "@/lib/legacyStorage";
import { dockMoved, pop, useDockFlip, useStuckPop } from "@/lib/dockFlip";
import { NARROW_QUERY, WIDE_QUERY } from "@/lib/layoutQuery";

/** The home headline: always the same line (Peter, 21 Nov 2026, C204), matching the page title's "Kam na výlet". */
const HEADLINE = "Kam na výlet?";

interface Props {
  /** The best known trips, rendered with the page; every trip loads after it. */
  trails: TrailDetail[];
  /** Towns that get the "Výlety okolo …" button (lib/townTrips.ts). */
  knownTowns: string[];
  /** The day the page was built (Slovak time). Until the browser knows today, the known-trips title uses its month, so the
   * server's page and the first browser render agree (night test 23 Dec 2026: "na december" against "na január" was React error 418). */
  builtOn: string;
}

/** Cards shown at first, and added by each "Ukázať ďalšie". */
const PAGE = 30;
/** Fewer matching trips than this: the search also forgives typos. */
const FUZZY_BELOW = 6;

const DESKTOP_QUERY = WIDE_QUERY;

/** Goal filters, most common first. */
const GOAL_FILTERS: DestinationKind[] = ["vrchol", "vodopad", "pleso", "hrad", "jaskyna", "roklina", "vyhliadka", "chata"];

/** Time on the trail (walking minutes at the group's pace), in buckets (Peter, 2026-10-22). */
const TIME_FILTERS: { key: string; label: string; min: number; max: number }[] = [
  { key: "2", label: "do 2 h", min: 0, max: 120 },
  { key: "4", label: "2 – 4 h", min: 121, max: 240 },
  { key: "6", label: "4 – 6 h", min: 241, max: 360 },
  { key: "x", label: "nad 6 h", min: 361, max: Infinity },
];

/** How far from the start, in minutes of travel there (Peter, 2026-10-22: "miesta okolo"). */
const FAR_FILTERS = [30, 60, 90, 120] as const;
const DIFFICULTIES: Difficulty[] = ["lahka", "stredna", "tazka"];

/**
 * Zoomed in, the list shows the trips nearest the map's centre, the better known ones a little
 * ahead: each point of popularity (rank 0-100) counts as this many km closer. 0.1 = the best
 * known trip competes with one 10 km nearer. Raise it to favour popular trips, lower it for distance.
 */
const KM_PER_RANK = 0.1;
/** The header sun sits between the logo and the buttons: at 0.64 the EN/SK button covered it on phones (Peter, 2026-10-26). */
const HEADER_SUN_X = 0.42;
/** Zoomed far in, the list still takes trips from at least this far round the map (km, half a side). */
const LIST_MIN_HALF_KM = 11;

/** Trips outside the named mountain ranges: they join the closest area. */
const OTHER_REGION = "Ďalšie";

/** Phones: room kept free at the bottom of the map for the trip preview (its card is about 170 px tall; 230 pushed a
 * found trip up under the legend, Peter 16 Dec 2026). */
const SHEET_INSET = 186;
const MAP_HINT_KEY = "turuj-map-hint";

type Box = [number, number, number, number];
type Preview =
  | { kind: "trip"; slug: string; also: string[]; x: number; y: number; peek: boolean }
  | { kind: "trail"; nearby: { slug: string; km: number }[]; x: number; y: number };

function subscribeDesktop(cb: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/** True at Tailwind `lg:` and up; false on the server. Used to mount exactly one map. */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false
  );
}

/**
 * The whole list is fetched and built once per visit, not on every return to
 * the home page; a failed fetch (offline) is tried again next time. It comes
 * packed (public/data/home-list.json, a third of list.json's 1.7 MB; see
 * scripts/pack-list.mjs), which matters most on a slow phone.
 */
let allTrailsP: Promise<TrailDetail[] | null> | null = null;
let allTrailsDone: TrailDetail[] | null = null;
function loadAllTrails(): Promise<TrailDetail[] | null> {
  allTrailsP ??= fetch("/data/home-list.json")
    .then((r) => (r.ok ? (r.json() as Promise<PackedList>) : null))
    .then((packed) => {
      if (!packed) return null;
      const list = unpackList(packed);
      const trips = list.trips.map(summaryFromList).sort((a, b) => b.rank - a.rank);
      return (allTrailsDone = trips.map(trailDetailFrom));
    })
    .catch(() => null)
    .then((trips) => {
      if (!trips) allTrailsP = null;
      return trips;
    });
  return allTrailsP;
}

/** Every trip from public/data/trips/list.json (via its packed copy), best known first; `initial` until it has loaded. */
function useAllTrails(initial: TrailDetail[]): { trails: TrailDetail[]; done: boolean } {
  const [all, setAll] = useState<TrailDetail[] | null>(allTrailsDone);
  // The fetch has answered (or failed): the list won't change by itself any more.
  const [done, setDone] = useState(allTrailsDone !== null);
  useEffect(() => {
    if (allTrailsDone) return;
    let cancelled = false;
    // Offline: the trips rendered with the page are still there.
    loadAllTrails().then((trips) => {
      if (cancelled) return;
      if (trips) setAll(trips);
      setDone(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return { trails: all ?? initial, done };
}

/** A start this far from its table town gets the real drives from /api/drives (a town button sits on the town). */
const OFF_TOWN_M = 1000;

const goalOf = (d: TrailDetail): LatLng | null => d.trail.goal_location ?? primaryTrailhead(d)?.location ?? null;

/** One dot per mountain range for the zoomed-out map; trips outside the ranges join the closest. */
function areasOf(trails: TrailDetail[]): BrowseArea[] {
  const groups = new Map<string, { pts: LatLng[]; box: Box }>();
  const loose: LatLng[] = [];
  for (const d of trails) {
    const at = goalOf(d);
    const region = d.trail.region_name;
    if (!at || !region) continue;
    if (region.startsWith(OTHER_REGION)) {
      loose.push(at);
      continue;
    }
    // The zoom box covers whole trails, not just their goals, so a tap shows every trail of the area.
    const b = d.trail.bbox;
    const tb: Box = b ? [b.sw.lon, b.sw.lat, b.ne.lon, b.ne.lat] : [at.lon, at.lat, at.lon, at.lat];
    const g = groups.get(region);
    if (!g) groups.set(region, { pts: [at], box: tb });
    else {
      g.pts.push(at);
      g.box = [Math.min(g.box[0], tb[0]), Math.min(g.box[1], tb[1]), Math.max(g.box[2], tb[2]), Math.max(g.box[3], tb[3])];
    }
  }
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const areas = [...groups].map(([name, { pts, box }]) => ({
    name,
    short: name.split(/,| a /)[0].trim(),
    location: { lat: median(pts.map((p) => p.lat)), lon: median(pts.map((p) => p.lon)) },
    n: pts.length,
    bbox: box,
  }));
  // Trips outside the named areas count toward the nearest one (for its size), without stretching its box.
  for (const p of loose) {
    let best = areas[0];
    let bestD = Infinity;
    for (const a of areas) {
      const d = (a.location.lat - p.lat) ** 2 + (a.location.lon - p.lon) ** 2;
      if (d < bestD) [best, bestD] = [a, d];
    }
    if (best) best.n++;
  }
  // Biggest first: when labels would overlap, the bigger area keeps its name.
  return areas.sort((a, b) => b.n - a.n).map(({ name, short, location, bbox }) => ({ name, short, location, bbox }));
}

/** The area outlines (pipeline/areas.py): they split Slovakia and give each area its dot and zoom box. */
function useAreaOutlines(): GeoJSON.FeatureCollection | null {
  const [outlines, setOutlines] = useState<GeoJSON.FeatureCollection | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/data/map/areas.json", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((fc) => fc && setOutlines(fc))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);
  return outlines;
}

function areasFrom(outlines: GeoJSON.FeatureCollection): BrowseArea[] {
  return outlines.features.map((f) => {
    const p = f.properties as { id: string; name: string; short: string; label: [number, number]; bbox: Box };
    return { id: p.id, name: p.name, short: p.short, location: { lon: p.label[0], lat: p.label[1] }, bbox: p.bbox };
  });
}

/** Where the home map was when the visitor left the page. */
let lastView: MapView | null = null;

/**
 * Home, map first: every trip on one map (coloured lines over the
 * grey trail network), with search, a filter menu, and a list that follows the
 * map, nearest first. Picking a day adds "Vyrazte najneskôr"; trips that don't
 * fit that day (too late or closed) are washed out after the rest. A trip with
 * no stop near it is never washed out for that (Peter 2026-10-22): by bus, it is
 * planned by car, as its trip page does.
 */
function fitsDay(i: TripCardItem): boolean {
  return !i.closed && (!i.fit || i.fit.status === "fits");
}

export function HomeExplorer({ trails: initial, knownTowns, builtOn }: Props) {
  const { trails, done: listDone } = useAllTrails(initial);
  // Back on the list: stops added on a trip page don't follow into the next one.
  useEffect(() => clearAllStops(), []);
  // Kids are back on home as a chip (outside review A33, Peter 10 Dec 2026; C155 had taken the switch away and
  // left adult times next to the cards' kids icon): kids' pace and only trips for kids, the same setting as the trip page.
  const { date, today, travel, withKids, easier, update } = useTripSettings();
  // After a saved plan was open, the list shows its own day again, not the plan's (Peter, 26 Nov 2026).
  useOwnDay();
  const t = useT();
  const lang = useLang();
  // Several kinds at once (testers): empty = every kind.
  const [goalFilter, setGoalFilter] = useState<DestinationKind[]>([]);
  const [diffFilter, setDiffFilter] = useState<Difficulty[]>([]);
  const [timeFilter, setTimeFilter] = useState<string[]>([]);
  const [farFilter, setFarFilter] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const listId = useId();
  const [activeOpt, setActiveOpt] = useState(-1);
  const [placeIndex, setPlaceIndex] = useState<PlaceSearch | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const transit = travel === "transit";
  const { start, ready: startReady, picking, setManualStart } = useUserLocation();
  // The lower part shows once the phone's own plans, start and full trip list are in (lib/homeSettle.ts).
  const settled = today !== null && startReady && listDone;
  useEffect(() => (settled ? showSettledHome() : undefined), [settled]);
  const [selected, setSelected] = useState<string | null>(null);
  // A trip found by search stands alone on the map (Peter 16 Dec 2026): the other trips come back once it is closed.
  const [searched, setSearched] = useState<string | null>(null);
  const alone = searched !== null && searched === selected ? searched : null;
  // The picked trip's other routes to the same place, from its own file.
  const [otherRoutes, setOtherRoutes] = useState<{ slug: string; lines: number[][][] } | null>(null);
  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    fetch(`/data/trips/${selected}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<{ routes?: { slug: string; up: number[][] }[] }>) : null))
      .then((t) => {
        if (cancelled) return;
        setOtherRoutes({ slug: selected, lines: (t?.routes ?? []).filter((r) => r.slug !== selected).map((r) => r.up) });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selected]);
  const alternatives = selected && otherRoutes?.slug === selected ? otherRoutes.lines : undefined;
  // A trip found by search opens framed on all of its routes, once they have loaded (Peter, 16 Dec 2026: Skalka's
  // other route was cut off at the left and the right was empty).
  const fitAllFor = useRef<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  // Testers didn't see at first that the map can be tapped: a hint until the first touch, once per browser.
  const [mapHint, setMapHint] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (!localStorage.getItem(MAP_HINT_KEY)) setMapHint(true);
    } catch {
      // Storage blocked: no hint rather than a hint every time.
    }
  }, []);
  const dropMapHint = () => {
    if (!mapHint) return;
    setMapHint(false);
    try {
      localStorage.setItem(MAP_HINT_KEY, "1");
    } catch {
      // Storage blocked: it just shows again next visit.
    }
  };
  const [preview, setPreview] = useState<Preview | null>(null);
  // Escape closes a searched trip and brings the other trips back.
  useEffect(() => {
    if (!alone) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSearched(null);
      setSelected(null);
      setPreview(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [alone]);
  // Phones: the map is a card in the page; the round button opens it full screen.
  const [fullMap, setFullMap] = useState(false);
  const mapCardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fullMap) return;
    document.body.style.overflow = "hidden";
    // Escape closes the full-screen map like the trip page's (C98); while a start is being picked, that has its own way out.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !picking && setFullMap(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [fullMap, picking]);
  // Full screen, Tab stays in the map and closing gives the focus back to its button.
  useModalFocus(mapCardRef, fullMap);
  const showMapCard = useCallback(() => mapCardRef.current?.scrollIntoView({ block: "nearest", behavior: smoothScroll() }), []);
  // Back on the home page the map opens where it was left (kept for this visit, not stored).
  const [mapView, setMapView] = useState<MapView | null>(() => lastView);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const itemRefs = useRef(new Map<string, HTMLElement>());
  const columnRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const pickedRef = useRef<HTMLDivElement>(null);
  // The stuck search row and picked card move with the top bar and start reminder as one piece.
  const searchRowRef = useRef<HTMLDivElement>(null);
  useDockFlip(pickedRef);
  useDockFlip(searchRowRef);
  useStuckPop(searchRowRef);
  const isDesktop = useIsDesktop();
  // Picking the start on a phone: the map goes full screen so the pin in its middle is easy to place,
  // and closes again when the start is set or picking is cancelled (Peter, 2026-10-29).
  const [pickOpened, setPickOpened] = useState(false);
  if (picking && !isDesktop && !fullMap && !pickOpened) {
    setPickOpened(true);
    setFullMap(true);
  }
  if (!picking && pickOpened) {
    setPickOpened(false);
    setFullMap(false);
  }
  const focusKey = useRef(0);
  const moveMap = useCallback((f: Omit<Extract<MapFocus, { kind: "box" }>, "key"> | Omit<Extract<MapFocus, { kind: "point" }>, "key">) => {
    focusKey.current += 1;
    setFocus({ ...f, key: focusKey.current } as MapFocus);
  }, []);

  // Drive time to every trail from the weekly precomputed table, via the town nearest the start.
  const destinations = useMemo(() => trails.map((t) => driveDestination(t)), [trails]);
  // Drive times are shown by train/bus too (muted), so the two can be compared.
  const { drives, status: driveStatus } = useTownDrives(start);
  // Away from the table town (my location, a typed place): the real drives, all in one router call.
  const offTown = start !== null && drives !== null && haversineM(start, { lat: drives.town.lat, lon: drives.town.lon }) > OFF_TOWN_M;
  const startDrives = useStartDrives(start, offTown);

  const { listedAll, noneFit } = useMemo(() => {
    const now = new Date();
    // Far from its table town the time is a rougher guess: shown with "~".
    const town: LatLng | null = drives ? { lat: drives.town.lat, lon: drives.town.lon } : null;
    const toTownKm = start && town ? haversineM(start, town) / 1000 : null;
    const all = trails.flatMap((detail, i): TripCardItem[] => {
      const dest = destinations[i];
      const stop = nearestStop(detail);
      if (easier && !detail.trail.family_friendly) return [];
      if (goalFilter.length > 0 && !goalFilter.includes(detail.trail.goal ?? "ine")) return [];
      // Another, easier route to the place counts too, and the card says so (A13, Peter 2026-10-26).
      const viaEasier = diffFilter.length > 0 && !diffFilter.includes(detail.trail.difficulty) && !!detail.trail.easier && diffFilter.includes(detail.trail.easier.difficulty);
      if (diffFilter.length > 0 && !diffFilter.includes(detail.trail.difficulty) && !viaEasier) return [];
      // The trip page's own route once it was opened from this start (the same number on both pages),
      // else the real drive from this start (/api/drives, away from the table towns),
      // else the trip page's first guess: the weekly table from the nearest town, or a straight-line estimate.
      const exact = start && dest ? (knownDriveMin(start, dest) ?? startDrives?.[detail.trail.slug] ?? null) : null;
      const table = drives?.minutes[detail.trail.slug] ?? null;
      const estimate = exact === null && table === null && driveStatus !== "loading" && start !== null && dest !== null;
      const carMin =
        exact ?? (start && dest && (table !== null || estimate) ? quickDriveMin(start, dest, table !== null ? drives : null, table) : null);
      const approx = exact === null && (estimate || (table !== null && toTownKm! > TOWN_EXACT_KM));
      // By bus or train: an estimate from the road time (no timetables yet), so the day still counts the ride.
      // No stop near the trail: by car after all, like the trip page.
      const byBus = transit && stop !== null;
      const driveMin = byBus ? (carMin !== null ? transitMinutes(carMin) : null) : carMin;
      // The walk the trip page counts: from the parking (by car) or the stop (by train/bus), the walk to the trail and back included.
      const walk = pickWalk(routeWalk(detail), byBus, detail.parkingLots.length > 0);
      const hikeMin = walk ? walkMinutes(walk, withKids) : hikeMinutes(detail.trail.duration_min, withKids);
      // A clearly shorter route to the same place (its own trip page): the place fits a short-walk filter through it.
      const short = detail.trail.shorter?.[byBus ? "bus" : "car"];
      const shortMin = short ? hikeMinutes(short.min, withKids) : null;
      const fitsTime = (m: number | null) => m !== null && TIME_FILTERS.some((f) => timeFilter.includes(f.key) && m >= f.min && m <= f.max);
      // A clearly longer route counts the same way: "nad 6 h" finds a place whose main route is a short one, and the
      // card names that route's walk. Only when the place is on the list through it (Peter, 2026-11-24).
      const longMin =
        timeFilter.length > 0 ? longerFit(detail.trail.longer?.[byBus ? "bus" : "car"], fitsTime(hikeMin) || fitsTime(shortMin), (m) => hikeMinutes(m, withKids), fitsTime) : null;
      if (timeFilter.length > 0 && !fitsTime(hikeMin) && !fitsTime(shortMin) && longMin === null) return [];
      if (farFilter !== null && start && driveMin !== null && driveMin > farFilter) return [];
      const th = primaryTrailhead(detail);
      const sun = sunLocation(detail);
      return [
        {
          detail,
          hikeMin,
          shortMin,
          longMin,
          easierRoute: viaEasier ? detail.trail.easier!.difficulty : null,
          walkM: walk?.m ?? detail.trail.distance_m,
          ascentM: walk?.ascentM ?? detail.trail.ascent_m,
          driveMin,
          carMin,
          driveApprox: approx,
          driveLoading: driveStatus === "loading",
          distanceM: start && th ? haversineM(start, th.location) : null,
          fit: date && today && sun ? dayFit({ date, now, driveMin, hikeMin, location: sun }) : null,
          closed: date !== null && activeClosures(detail.closures, date).length > 0,
          closedText: date !== null ? closedLine(detail.closures, date, today ?? date, lang) : null,
          closedShort: date !== null ? closedLine(detail.closures, date, today ?? date, lang, true) : null,
          stop: byBus ? stop : null,
          nearStop: stop,
          noStop: transit && !stop,
        },
      ];
    });
    if (start) {
      const key = (i: TripCardItem) => i.carMin ?? (i.distanceM ?? Infinity) / 1000;
      all.sort((a, b) => key(a) - key(b));
    }
    const out = (i: TripCardItem) => i.closed;
    const open = all.filter((i) => !out(i));
    const fitting = open.filter(fitsDay);
    // Trips the day is too short for, then closed ones, stay on the map and in
    // the list, washed out, after the ones that fit; so a search for Rysy in winter still finds it.
    const late = open.filter((i) => !fitsDay(i));
    const noneFit = fitting.length === 0 && open.length > 0;
    // Places on the list only through a longer route come after every real match, late ones included.
    return { listedAll: [...realMatchesFirst([...fitting, ...late]), ...all.filter(out)], noneFit };
  }, [trails, destinations, drives, startDrives, driveStatus, withKids, easier, goalFilter, diffFilter, timeFilter, farFilter, date, today, start, transit, lang]);

  const bySlug = useMemo(() => new Map(listedAll.map((i) => [i.detail.trail.slug, i])), [listedAll]);

  // The list: what the search finds anywhere, else the trips on the map and a little around it.
  // Typing stays quick: the list follows a beat behind the keys on slow phones.
  const deferredQuery = useDeferredValue(query);
  const words = useMemo(() => plain(deferredQuery).split(/\s+/).filter(Boolean), [deferredQuery]);
  // Each trip's searchable name, made once per list rather than on every key press.
  const nameKeys = useMemo(() => new Map(trails.map((d) => [d, plain(`${d.trail.name} ${d.trail.region_name ?? ""}`)])), [trails]);
  // Places on and by the trips (starts, car parks, stops, huts): fetched once someone starts searching.
  const wantsPlaces = searchOpen || words.length > 0;
  useEffect(() => {
    if (!wantsPlaces || placeIndex) return;
    let cancelled = false;
    fetch("/data/search.json")
      .then((r) => (r.ok ? (r.json() as Promise<SearchIndexFile>) : null))
      .then((f) => {
        if (f && !cancelled) setPlaceIndex(preparePlaces(f));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [wantsPlaces, placeIndex]);
  const placeResults = useMemo(() => (placeIndex ? searchPlaces(placeIndex, words) : null), [placeIndex, words]);
  const nameMatches = useCallback(
    (d: TrailDetail) => {
      const key = nameKeys.get(d) ?? plain(`${d.trail.name} ${d.trail.region_name ?? ""}`);
      return words.every((w) => key.includes(w));
    },
    [words, nameKeys]
  );
  // Only when that finds few trips: trips whose name is a typo or two away ("chopk" finds Chopok),
  // with how many slips, so they can sit below the exact ones.
  const fuzzyTrips = useMemo(() => {
    const out = new Map<TrailDetail, number>();
    if (words.length === 0) return out;
    let exact = 0;
    // count name matches only: places found by a typo ("stebsk" ~ the place Štrbské pleso) bring in many
    // trips and would otherwise switch this off, leaving the trip named Štrbské pleso below them
    for (const d of trails) if (nameMatches(d)) exact++;
    if (exact >= FUZZY_BELOW) return out;
    for (const d of trails) {
      if (nameMatches(d)) continue;
      const slips = fuzzyScore(words, nameKeys.get(d) ?? plain(`${d.trail.name} ${d.trail.region_name ?? ""}`));
      if (slips !== null) out.set(d, slips);
    }
    return out;
  }, [words, trails, nameKeys, nameMatches]);
  // A trip matches by its name, or by a place it starts, passes or ends at (and the places right by it).
  const matches = useCallback(
    (d: TrailDetail) => nameMatches(d) || Boolean(placeResults?.slugs.has(d.trail.slug)) || fuzzyTrips.has(d),
    [nameMatches, placeResults, fuzzyTrips]
  );
  const scoped = useMemo(() => {
    // A trip named like the search comes first, even when it is closed or too long that day.
    if (words.length > 0) {
      const found = listedAll.filter((i) => matches(i.detail));
      return [...found.filter((i) => nameMatches(i.detail)), ...found.filter((i) => !nameMatches(i.detail))];
    }
    if (!mapView || mapView.zoom < mapView.areaZoom - 1) return listedAll;
    // With a start, the trips on the map (and a little around it) in the order of the
    // rest of the list: nearest to the start first, not to the map centre (Peter, 2026-10-26).
    if (start) {
      const [w, s, e, n] = mapView.bounds;
      const padX = Math.max((e - w) * 0.25, (LIST_MIN_HALF_KM - (e - w) * 37) / 74);
      const padY = Math.max((n - s) * 0.25, (LIST_MIN_HALF_KM - (n - s) * 55.6) / 111.2);
      const inView = listedAll.filter((i) => {
        const at = goalOf(i.detail);
        return !!at && at.lon >= w - padX && at.lon <= e + padX && at.lat >= s - padY && at.lat <= n + padY;
      });
      if (inView.length > 0) return inView;
    }
    const [lon, lat] = mapView.center;
    const score = (i: TripCardItem) => {
      const at = goalOf(i.detail);
      return at ? haversineM({ lat, lon }, at) / 1000 - KM_PER_RANK * (i.detail.trail.rank ?? 0) : Infinity;
    };
    // Best first; trips the day is too short for stay after the ones that fit, as on the rest of the list.
    const ranked = listedAll.map((i) => ({ i, s: score(i), late: !fitsDay(i), via: i.longMin != null }));
    ranked.sort((a, b) => Number(a.via) - Number(b.via) || Number(a.late) - Number(b.late) || a.s - b.s);
    return ranked.filter((r) => r.s < Infinity).map((r) => r.i);
  }, [listedAll, words, matches, nameMatches, mapView, start]);

  // Cards come in pages; a new filter or another part of the map starts again from the first page.
  const filterKey = [goalFilter.join(), diffFilter.join(), timeFilter.join(), farFilter, withKids, easier, date, travel, query].join("|");
  // `from`: where the last "Ukázať ďalšie" started, so the cards it added slide in (and only those).
  const [paging, setPaging] = useState<{ key: string; n: number; from?: number }>({ key: filterKey, n: PAGE });
  const limit = paging.key === filterKey ? paging.n : PAGE;
  const addedFrom = paging.key === filterKey ? paging.from : undefined;
  const visible = useMemo(() => {
    const page = scoped.slice(0, limit);
    // A trip picked on the map is always in the list, first if it would not be shown.
    const picked = selected ? bySlug.get(selected) : undefined;
    return picked && !page.includes(picked) ? [picked, ...page] : page;
  }, [scoped, limit, selected, bySlug]);

  const season = seasonOf(date ? new Date(`${date}T12:00`) : new Date());
  const dayWord = date && today ? dayInSentence(date, new Date(), lang) : null;

  // The map: every trip that passes the filters; the ones the day is too short for washed out; a check on the
  // square of a place the visitor has been to (Peter, 25 Nov 2026, C213).
  const visitedTrips = useVisitedTrips();
  const mapTrips = useMemo<BrowseTrip[]>(
    () =>
      listedAll.flatMap((item) => {
        const { detail } = item;
        const at = goalOf(detail);
        const th = primaryTrailhead(detail);
        if (!at) return [];
        const dim = !fitsDay(item);
        return [{ slug: detail.trail.slug, name: detail.trail.name, goal: detail.trail.goal ?? "ine", rank: detail.trail.rank ?? 0, location: at, start: th?.location ?? at, dim, closed: item.closed, visited: visitedTrips.has(detail.trail.slug) }];
      }),
    [listedAll, visitedTrips]
  );
  const outlines = useAreaOutlines();
  // Until the outlines arrive (or if they can't), the dots come from the trips themselves.
  const areas = useMemo(() => (outlines ? areasFrom(outlines) : areasOf(trails)).map((a) => ({ ...a, name: regionIn(lang, a.name) })), [outlines, trails, lang]);

  const registerItem = useCallback((slug: string, el: HTMLElement | null) => {
    if (el) itemRefs.current.set(slug, el);
    else itemRefs.current.delete(slug);
  }, []);

  const tripBox = useCallback((d: TrailDetail): Box | null => {
    const b = d.trail.bbox;
    return b ? [b.sw.lon, b.sw.lat, b.ne.lon, b.ne.lat] : null;
  }, []);

  /** Pick a trip: on a phone its preview opens; on a computer the line and its card light up. */
  const pickTrip = useCallback(
    (slug: string | null, also: string[] = [], at = { x: 0, y: 0 }) => {
      setSelected(slug);
      if (!slug) {
        setPreview(null);
        return;
      }
      if (isDesktop) {
        setPreview(null);
        requestAnimationFrame(() => revealPicked(pickedRef));
      } else {
        setPreview({ kind: "trip", slug, also, ...at, peek: false });
      }
    },
    [isDesktop]
  );

  const goToTrip = useCallback(
    (slug: string) => {
      const item = bySlug.get(slug);
      const box = item ? tripBox(item.detail) : null;
      if (!isDesktop) showMapCard();
      if (box) moveMap({ kind: "box", bbox: box, maxZoom: 13 });
      fitAllFor.current = box ? slug : null;
      setSearched(slug);
      pickTrip(slug);
    },
    [bySlug, tripBox, isDesktop, moveMap, pickTrip, showMapCard]
  );
  useEffect(() => {
    if (!otherRoutes || fitAllFor.current !== otherRoutes.slug) return;
    fitAllFor.current = null;
    const item = bySlug.get(otherRoutes.slug);
    const box = item ? tripBox(item.detail) : null;
    if (!box || otherRoutes.lines.length === 0) return;
    let [w, s, e, n] = box;
    for (const line of otherRoutes.lines) {
      for (const [lon, lat] of line) {
        w = Math.min(w, lon);
        e = Math.max(e, lon);
        s = Math.min(s, lat);
        n = Math.max(n, lat);
      }
    }
    moveMap({ kind: "box", bbox: [w, s, e, n], maxZoom: 13 });
  }, [otherRoutes, bySlug, tripBox, moveMap]);

  // ---- search: trips, mountain ranges, towns
  const towns = useMemo(() => getTowns(), []);
  const results = useMemo(() => {
    if (words.length === 0) return null;
    const has = (s: string) => words.every((w) => plain(s).includes(w));
    const first = (s: string) => plain(s).startsWith(words[0]) || plain(s).includes(` ${words[0]}`);
    // No range named like the search: forgive a typo ("tarty" finds the Tatry), fewest slips first.
    let ranges = areas.filter((a) => has(a.name));
    if (ranges.length === 0)
      ranges = areas
        .map((a) => ({ a, d: fuzzyScore(words, plain(a.name)) }))
        .filter((x): x is { a: (typeof areas)[number]; d: number } => x.d !== null)
        .sort((x, y) => x.d - y.d)
        .map((x) => x.a);
    ranges = ranges.slice(0, 3);
    // trip names first, then trips at the typed place, then trips at the places next to it
    const atPlace = new Set(placeResults?.hits.flatMap((h) => h.place.trips));
    // A name off by a typo counts as named too (just below an exact one), so "stebsk" puts the trip
    // Štrbské pleso above trips that only pass the place Štrbské pleso.
    const firstFuzzy = (s: string) => fuzzyScore(words.slice(0, 1), plain(s).split(/[\s\-–,.()/]+/)[0] ?? "") !== null;
    const named = (d: TrailDetail) =>
      (nameMatches(d) ? 4 : fuzzyTrips.has(d) ? 3 : 0) +
      Number(first(d.trail.name) || (fuzzyTrips.has(d) && firstFuzzy(d.trail.name))) * 2 +
      Number(atPlace.has(d.trail.slug));
    const trips = listedAll
      .filter((i) => matches(i.detail))
      .sort(
        (a, b) =>
          named(b.detail) - named(a.detail) ||
          (fuzzyTrips.get(a.detail) ?? 0) - (fuzzyTrips.get(b.detail) ?? 0) ||
          (b.detail.trail.rank ?? 0) - (a.detail.trail.rank ?? 0)
      )
      .slice(0, 6);
    const places = towns.filter((t) => has(t.name)).slice(0, 3);
    return { ranges, trips, places };
  }, [words, areas, listedAll, matches, nameMatches, fuzzyTrips, towns, placeResults]);

  // A known town typed into the search offers "Vyrážam z …": a start, not only a move of the map.
  const townMatch = useMemo(() => (plain(query).trim().length >= 3 ? (suggestTowns(query, towns, 1)[0] ?? null) : null), [query, towns]);
  // The results fade out for 120 ms when the box closes, so they keep what they showed (Peter, 17 Nov).
  const searchOpenNow = searchOpen && !!results;
  const searchPresence = usePresence(searchOpenNow, 120);
  const [lastSearch, setLastSearch] = useState({ results, townMatch });
  if (searchOpenNow && (lastSearch.results !== results || lastSearch.townMatch !== townMatch)) setLastSearch({ results, townMatch });
  const sr = searchOpenNow ? results : lastSearch.results;
  const tm = searchOpenNow ? townMatch : lastSearch.townMatch;
  const townTracked = useRef(false);
  useEffect(() => {
    if (!townMatch) {
      townTracked.current = false;
      return;
    }
    if (townTracked.current) return;
    townTracked.current = true;
    track("trip_search_town");
  }, [townMatch]);
  // One "trip_search" per typed text, whether it came from Enter or from tapping a result.
  const searchedFor = useRef("");
  const noteSearch = (hit: boolean) => {
    const q = plain(query).trim();
    if (!q || q === searchedFor.current) return;
    searchedFor.current = q;
    track("trip_search", { result: hit ? "hit" : "miss" });
  };

  const closeMenus = useCallback(() => {
    setSearchOpen(false);
    setFiltersOpen(false);
  }, []);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!toolsRef.current?.contains(e.target as Node)) closeMenus();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [closeMenus]);

  const showOnMap = (focusTo: Parameters<typeof moveMap>[0]) => {
    noteSearch(true);
    setQuery("");
    closeMenus();
    setPreview(null);
    if (!isDesktop) showMapCard();
    moveMap(focusTo);
  };

  const filterCount = goalFilter.length + diffFilter.length + timeFilter.length + (farFilter !== null && start ? 1 : 0);
  // C83: the list came back empty. Only fixed choices go out (why + how many filters), never typed text or places.
  useEffect(() => {
    if (visible.length === 0) trackListEmpty({ why: listedAll.length === 0 ? "filters" : "map", filters: filterCount });
  }, [visible.length, listedAll.length, filterCount]);

  const zoomedIn = !!mapView && mapView.zoom >= mapView.areaZoom - 1;
  // Peter, 2026-11-11: a short title saying what the list is, and the order as a small line under it
  // ("Výlety na zajtra" / "najbližšie od Žiliny"), instead of one long "Stihnete zajtra, na mape najbližšie k vášmu štartu".
  // No day in the title (Peter, 29 Dec 2026: "Výlety na zajtra" assumed everyone plans for tomorrow); the day
  // picker above the list says which day the times are for.
  const startName = start?.source === "manual" ? startTown(start) : null;
  // Only a form we're sure of ("od Žiliny"); otherwise the plain "k vášmu štartu".
  const startGen = startName ? genitiveFrom(startName) : null;
  const fromName = lang === "en" ? startName : startGen?.text;
  const heading = words.length > 0
    ? t("Výsledky pre „{q}“", { q: query.trim() })
    : start
        ? t("Výlety okolo vás")
        : zoomedIn
          ? t("Výlety v tejto časti mapy")
          : t("Tisíce výletov po celom Slovensku");
  const headingSort = words.length > 0
    ? null
    : start
      ? start.source !== "manual"
        ? t("najbližšie k vám")
        : startGen?.confident
          ? t("najbližšie od {from}", { from: fromName ?? "" })
          : t("najbližšie k vášmu štartu")
      : null;

  const pickedItem = isDesktop && selected ? bySlug.get(selected) : undefined;
  // The list under it: the picked card is shown on its own above.
  const listed = pickedItem ? visible.filter((i) => i !== pickedItem) : visible;

  const cardList = (items: TripCardItem[]) =>
    items.map((item, i) => (
      <TripCard
        enter={addedFrom !== undefined && i >= addedFrom ? i - addedFrom : undefined}
        key={item.detail.trail.id}
        item={item}
        dayWord={dayWord}
        transit={transit}
        active={isDesktop && selected === item.detail.trail.slug}
        onActive={setPointed}
        registerItem={registerItem}
      />
    ));

  const previewTrip = preview?.kind === "trip" ? bySlug.get(preview.slug) : undefined;
  // The phone sheet slides up and down; it keeps what it showed while it slides away (Peter, 17 Nov).
  const [lastPreview, setLastPreview] = useState(preview);
  if (preview && preview !== lastPreview) setLastPreview(preview);
  const sp = preview ?? lastPreview;
  const spTrip = sp?.kind === "trip" ? bySlug.get(sp.slug) : undefined;
  const sheetOpen = !!(preview && !isDesktop && (preview.kind === "trail" || previewTrip));
  const sheetPresence = usePresence(sheetOpen, 220);
  const sheet = sheetPresence.mounted && sp && (sp.kind === "trail" || spTrip) && (
    <div role="dialog" data-state={sheetPresence.state} aria-label={t("Náhľad výletu")} className="pres pres-sheet absolute inset-x-0 bottom-0 z-10 flex max-h-[70%] flex-col gap-3 overflow-y-auto rounded-t-[20px] border border-[var(--border)] bg-[var(--card-bg)] p-4 pb-[calc(16px+env(safe-area-inset-bottom))] shadow-[var(--shadow-float)]">
      <div className="flex items-center justify-between gap-3">
        <span className="mx-auto -mt-1 h-1 w-10 rounded-full bg-[var(--border)]" aria-hidden />
      </div>
      {spTrip ? (
        <>
          <MiniCard item={spTrip} />
          <LangLink
            href={`/trasa/${spTrip.detail.trail.slug}`}
            className="rounded-full bg-[var(--accent)] px-4 py-3 text-center text-[15px] font-bold text-[var(--accent-contrast)]"
          >
            {t("Vybrať tento výlet")}
          </LangLink>
          {sp.kind === "trip" && sp.also.length > 0 && (
            <OtherTrips title={t("Týmto miestom vedú aj")} items={sp.also.flatMap((s) => (bySlug.get(s) ? [{ item: bySlug.get(s)!, note: null }] : []))} onPick={goToTrip} />
          )}
        </>
      ) : (
        sp.kind === "trail" && (
          <>
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--segment-bg)] text-[var(--muted)]" aria-hidden>
                <UiIcon name="boot" size={22} />
              </span>
              <div>
                <h3 className="text-lg leading-tight font-bold">{t("Značený chodník")}</h3>
                <p className="text-sm text-[var(--muted)]">{t("Tento kúsok zatiaľ nie je v žiadnom našom výlete.")}</p>
              </div>
            </div>
            <OtherTrips
              title={sp.nearby.length ? t("Výlety v okolí") : t("V okolí zatiaľ nemáme výlet.")}
              items={sp.nearby.flatMap((n) => (bySlug.get(n.slug) ? [{ item: bySlug.get(n.slug)!, note: t("{km} km odtiaľto", { km: decimal(lang, n.km) }) }] : []))}
              onPick={goToTrip}
            />
          </>
        )
      )}
      <button type="button" onClick={() => pickTrip(null)} aria-label={t("Zavrieť")} className="absolute top-3 right-3 grid h-8 w-8 place-items-center rounded-full bg-[var(--segment-bg)]">
        <UiIcon name="close" size={14} />
      </button>
    </div>
  );

  // Computer: a small card next to the pointer (hover), or the "no trip here" card next to a clicked grey trail,
  // kept inside the map near its right and bottom edges.
  const peekTrip = isDesktop && preview?.kind === "trip" && preview.peek ? previewTrip : undefined;
  const popover = isDesktop && preview && (peekTrip || preview.kind === "trail") && (
    <div
      className={`absolute z-10 w-[300px] rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-3 shadow-[var(--shadow-float)] ${peekTrip ? "pointer-events-none" : ""}`}
      style={{ left: `min(${preview.x + 18}px, calc(100% - 308px))`, top: `max(8px, min(${preview.y - 60}px, calc(100% - ${peekTrip ? (peekTrip.closed ? 170 : 110) : 300}px)))` }}
    >
      {peekTrip ? (
        <MiniCard item={peekTrip} />
      ) : (
        preview.kind === "trail" && (
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-bold">{t("Značený chodník")}</h3>
                <p className="text-sm text-[var(--muted)]">{t("Tento kúsok zatiaľ nie je v žiadnom našom výlete.")}</p>
              </div>
              <button type="button" onClick={() => setPreview(null)} aria-label={t("Zavrieť")} className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--segment-bg)]">
                <UiIcon name="close" size={12} />
              </button>
            </div>
            <OtherTrips
              title={preview.nearby.length ? t("Výlety v okolí") : t("V okolí zatiaľ nemáme výlet.")}
              items={preview.nearby.flatMap((n) => (bySlug.get(n.slug) ? [{ item: bySlug.get(n.slug)!, note: t("{km} km odtiaľto", { km: decimal(lang, n.km) }) }] : []))}
              onPick={goToTrip}
            />
          </div>
        )
      )}
    </div>
  );

  const map = (
    <div className="relative h-full w-full" onPointerDownCapture={dropMapHint} onWheelCapture={dropMapHint}>
      <p className="sr-only">{t("Mapa ukazuje tie isté výlety ako zoznam výletov.")}</p>
      <BrowseMap
        trips={alone ? mapTrips.filter((m) => m.slug === alone) : mapTrips}
        areas={areas}
        outlines={outlines}
        selected={selected}
        alternatives={alternatives}
        highlighted={pointed}
        focus={focus}
        initialView={mapView}
        onView={(v) => {
          lastView = v;
          // The list follows the map without holding up the next frame of a pinch.
          startTransition(() => setMapView(v));
        }}
        onPick={(p) => (p ? pickTrip(p.slug, p.also, p) : pickTrip(null))}
        onHover={(h) => {
          setPointed(h?.slug ?? null);
          if (selected) return;
          setPreview((prev) => (h ? { kind: "trip", slug: h.slug, also: [], x: h.x, y: h.y, peek: true } : prev?.kind === "trip" && prev.peek ? null : prev));
        }}
        onTrailTap={(t) => {
          setSelected(null);
          setPreview({ kind: "trail", ...t });
        }}
        bottomInset={isDesktop ? 0 : SHEET_INSET}
        waitForUse={!isDesktop}
        ariaLabel={t("Mapa všetkých výletov")}
      />
      <div
        data-map-top
        className="pointer-events-none absolute left-3 z-[5] flex flex-col gap-1 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-2.5 py-1.5 text-[11px] text-[var(--muted)] shadow-[var(--shadow-float)]"
        style={{ top: fullMap ? "calc(12px + env(safe-area-inset-top))" : 12 }}
        aria-hidden
      >
        <span className="flex items-center gap-1.5">
          {t("málo chodené")} <PopularityKey /> {t("obľúbené")}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="block h-[3px] w-5 rounded-full bg-[#8a8f7a] opacity-60" /> {t("chodník bez výletu")}
        </span>
        {/* Only for a visitor who has ticked a place that is on the map now. */}
        {mapTrips.some((x) => x.visited) && (
          <span className="flex items-center gap-1.5" data-visited-legend>
            <span className="grid h-3.5 w-3.5 place-items-center rounded-full border border-[#14233b] bg-white text-[#14233b]">
              <UiIcon name="check" size={9} />
            </span>
            {t("boli ste tu")}
          </span>
        )}
      </div>
      {mapHint && !picking && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 z-[5] -translate-x-1/2 rounded-full bg-[#14233b]/90 px-4 py-2 text-[13px] font-semibold whitespace-nowrap text-white shadow-[var(--shadow-float)]" role="note">
          {isDesktop ? t("Kliknite na oblasť alebo trasu na mape") : t("Ťuknite na oblasť alebo trasu na mape")}
        </div>
      )}
      {sheet}
      {popover}
    </div>
  );

  // The search's results as a real combobox (outside review A41, 6 Dec 2026): arrow keys move through them,
  // Enter takes the one picked, and a screen reader hears which. Rows are numbered in the order they show.
  const optCount = (sr ? sr.ranges.length + sr.trips.length + sr.places.length : 0) + (tm ? 1 : 0);
  const optId = (n: number) => `${listId}-${n}`;
  let optN = 0;
  const nextOpt = () => {
    const n = optN++;
    return { id: optId(n), selected: n === activeOpt };
  };
  const tools = (
    <div ref={toolsRef} className="relative flex flex-col gap-2">
      {/* 16 px text: iPhone Safari zooms the whole page into any field with smaller text. On phones under
          420 px the Filtre button is icon-only and the padding tighter, so the placeholder still fits at 360 px. */}
      <div className="flex gap-1.5 min-[420px]:gap-2">
        <label className="relative flex-1">
          <span className="sr-only">{t("Hľadať výlet alebo pohorie")}</span>
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--muted)] min-[420px]:left-3.5">
            <UiIcon name="search" size={16} />
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchOpen(true);
              setFiltersOpen(false);
              setActiveOpt(-1);
            }}
            onFocus={() => setSearchOpen(true)}
            role="combobox"
            aria-expanded={searchOpenNow}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={searchOpenNow && activeOpt >= 0 && activeOpt < optCount ? optId(activeOpt) : undefined}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSearchOpen(false);
                setActiveOpt(-1);
              }
              if ((e.key === "ArrowDown" || e.key === "ArrowUp") && optCount > 0) {
                e.preventDefault();
                setSearchOpen(true);
                const step = e.key === "ArrowDown" ? 1 : -1;
                setActiveOpt((i) => (i < 0 ? (step > 0 ? 0 : optCount - 1) : (i + step + optCount) % optCount));
                return;
              }
              if (e.key === "Enter" && searchOpenNow && activeOpt >= 0 && activeOpt < optCount) {
                e.preventDefault();
                document.getElementById(optId(activeOpt))?.click();
                setActiveOpt(-1);
                return;
              }
              if (e.key === "Enter" && results) {
                noteSearch(results.ranges.length + results.trips.length + results.places.length > 0);
                const r = results.ranges[0];
                const t = results.trips[0];
                if (t) {
                  setQuery("");
                  closeMenus();
                  goToTrip(t.detail.trail.slug);
                } else if (r) showOnMap({ kind: "box", bbox: r.bbox, maxZoom: 11 });
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder={t("Hľadať výlet alebo pohorie")}
            autoComplete="off"
            className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--card-bg)] pr-2 pl-8 text-base shadow-[var(--shadow-float)] outline-none focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)] min-[420px]:pr-3 min-[420px]:pl-10 lg:shadow-none"
          />
        </label>
        <button
          type="button"
          aria-expanded={filtersOpen}
          onClick={() => {
            setFiltersOpen((v) => !v);
            setSearchOpen(false);
          }}
          className={`inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-semibold min-[420px]:px-4 shadow-[var(--shadow-float)] lg:shadow-none ${
            filterCount ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]" : "border-[var(--border)] bg-[var(--card-bg)]"
          }`}
        >
          <UiIcon name="filter" size={16} />
          {/* Under 420 px the word gives its room to the search placeholder; it is still read out. */}
          <span className="max-[419px]:sr-only">{filterCount ? `${t("Filtre")} · ${filterCount}` : t("Filtre")}</span>
          {filterCount ? (
            <span aria-hidden="true" className="min-[420px]:hidden">
              {filterCount}
            </span>
          ) : null}
        </button>
      </div>


      {searchPresence.mounted && sr && (
        <div id={listId} role="listbox" data-state={searchPresence.state} aria-label={t("Výsledky hľadania")} className="pres pres-fade absolute top-12 right-0 left-0 z-30 max-h-[60vh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-2 shadow-[var(--shadow-float)]">
          {tm && (
            <MenuRow
              {...nextOpt()}
              onClick={() => {
                setManualStart({ lat: tm.location.lat, lon: tm.location.lon, label: tm.name }, "suggestion");
                noteSearch(true);
                setQuery("");
                closeMenus();
              }}
              icon={<UiIcon name="pin" size={16} />}
              title={t("Vyrážam {from}", { from: townFrom(lang, tm.id, tm.name) })}
              note={t("Nastaviť ako štart a zoradiť výlety podľa cesty")}
            />
          )}
          {sr.ranges.length > 0 && <MenuTitle>{t("Pohoria")}</MenuTitle>}
          {sr.ranges.map((a) => (
            <MenuRow key={a.name} {...nextOpt()} onClick={() => showOnMap({ kind: "box", bbox: a.bbox, maxZoom: 11 })} icon={<UiIcon name="up" size={16} />} title={a.name} note={t("Ukázať výlety v pohorí na mape")} />
          ))}
          {sr.trips.length > 0 && <MenuTitle>{t("Výlety")}</MenuTitle>}
          {sr.trips.map(({ detail, hikeMin }) => (
            <MenuRow
              {...nextOpt()}
              key={detail.trail.slug}
              onClick={() => {
                noteSearch(true);
                setQuery("");
                closeMenus();
                goToTrip(detail.trail.slug);
              }}
              icon={<GoalTile goal={detail.trail.goal ?? "ine"} size={28} />}
              title={detail.trail.name}
              note={`${t(GOAL_LABEL[detail.trail.goal ?? "ine"])} · ${detail.trail.region_name ? regionIn(lang, detail.trail.region_name) : ""} · ${formatDurationShort(hikeMin)}`}
            />
          ))}
          {sr.places.length > 0 && <MenuTitle>{t("Obce a mestá")}</MenuTitle>}
          {sr.places.map((town) => (
            <MenuRow key={town.id} {...nextOpt()} onClick={() => showOnMap({ kind: "point", location: town.location, zoom: 10.5 })} icon={<UiIcon name="pin" size={16} />} title={town.name} note={t("Ukázať výlety okolo na mape")} />
          ))}
          {sr.ranges.length + sr.trips.length + sr.places.length === 0 && !tm && (
            <p className="p-2 text-sm text-[var(--muted)]">{t("Nič sa nenašlo. Skúste názov vrchu, chaty, pohoria alebo obce.")}</p>
          )}
        </div>
      )}

      <Reveal open={filtersOpen} className="absolute top-12 right-0 left-0 z-30">
        <div className="max-h-[70vh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-2 shadow-[var(--shadow-float)]">
          <MenuTitle>{t("Cieľ")}</MenuTitle>
          <div className="grid grid-cols-2">
            {[null, ...GOAL_FILTERS].map((g) => (
              <label key={g ?? "all"} className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-[15px] hover:bg-[var(--segment-bg)]">
                <input
                  type="checkbox"
                  checked={g === null ? goalFilter.length === 0 : goalFilter.includes(g)}
                  onChange={(e) => setGoalFilter((prev) => (g === null ? [] : e.target.checked ? [...prev, g] : prev.filter((x) => x !== g)))}
                  className="h-[18px] w-[18px] accent-[var(--accent)]"
                />
                {g && <span className="h-3 w-3 rounded-[3px]" style={{ background: GOAL_COLOUR[g] }} />}
                {g ? t(GOAL_PLURAL[g]) : t("Všetky ciele")}
              </label>
            ))}
          </div>
          <MenuTitle>{t("Náročnosť")}</MenuTitle>
          <div className="grid grid-cols-2">
            {DIFFICULTIES.map((d) => (
              <label key={d} className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-[15px] hover:bg-[var(--segment-bg)]">
                <input
                  type="checkbox"
                  checked={diffFilter.includes(d)}
                  onChange={(e) => setDiffFilter((prev) => (e.target.checked ? [...prev, d] : prev.filter((x) => x !== d)))}
                  className="h-[18px] w-[18px] accent-[var(--accent)]"
                />
                {t(DIFFICULTY_LABEL[d])}
              </label>
            ))}
          </div>
          <MenuTitle>{t("Čas na trase")}</MenuTitle>
          <div className="grid grid-cols-2">
            {TIME_FILTERS.map((f) => (
              <label key={f.key} className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-[15px] hover:bg-[var(--segment-bg)]">
                <input
                  type="checkbox"
                  checked={timeFilter.includes(f.key)}
                  onChange={(e) => setTimeFilter((prev) => (e.target.checked ? [...prev, f.key] : prev.filter((x) => x !== f.key)))}
                  className="h-[18px] w-[18px] accent-[var(--accent)]"
                />
                {t(f.label)}
              </label>
            ))}
          </div>
          <MenuTitle>{transit ? t("Cesta autobusom či vlakom") : t("Cesta autom")}</MenuTitle>
          {start ? (
            <div className="grid grid-cols-2">
              {[null, ...FAR_FILTERS].map((m) => (
                <label key={m ?? "all"} className="flex cursor-pointer items-center gap-2.5 rounded-lg p-2 text-[15px] hover:bg-[var(--segment-bg)]">
                  <input type="radio" name="far" checked={farFilter === m} onChange={() => setFarFilter(m)} className="h-[18px] w-[18px] accent-[var(--accent)]" />
                  {m === null ? t("Hocijako ďaleko") : m < 60 ? t("do {t} min", { t: m }) : t("do {t} h", { t: decimal(lang, m / 60, Number.isInteger(m / 60) ? 0 : 1) })}
                </label>
              ))}
            </div>
          ) : (
            <p className="p-2 text-sm text-[var(--muted)]">{t("Najprv vyberte, odkiaľ vyrážate.")}</p>
          )}
          <div className="sticky -bottom-2 mt-1 -mb-2 flex justify-between gap-2 border-t border-[var(--border)] bg-[var(--card-bg)] p-2">
            <button
              type="button"
              onClick={() => {
                setGoalFilter([]);
                setDiffFilter([]);
                setTimeFilter([]);
                setFarFilter(null);
              }}
              className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-semibold"
            >
              {t("Zrušiť filtre")}
            </button>
            <button type="button" onClick={() => setFiltersOpen(false)} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--accent-contrast)]">
              {t("Hotovo")}
            </button>
          </div>
        </div>
      </Reveal>
    </div>
  );

  const focusStart = () => {
    const box = document.querySelector<HTMLElement>("[data-start-chip]");
    box?.scrollIntoView({ behavior: smoothScroll(), block: "center" });
    box?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  };

  const showTomorrow = () => {
    update({ date: addDaysIso(isoDate(new Date()), 1) });
  };

  const list = (
    <section id="vylety" tabIndex={-1} className="flex flex-col gap-3 outline-none">
      {/* Only the heading is read out when the list changes, not every card in it. */}
      <div className="flex flex-col" aria-live="polite">
        <h2 className="font-display text-[19px] leading-tight font-bold">
          {heading}
          {withKids && words.length === 0 && <span className="font-semibold text-[var(--muted)]"> · {t("s deťmi")}</span>}
        </h2>
        {headingSort && <p className="text-sm text-[var(--muted)]">{headingSort}</p>}
      </div>

      {/* No start: the drive (and bus) to each trip can't be worked out yet, so say so before the list (Peter, 2026-10-26). */}
      {startReady && !start && words.length === 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--radius-card)] bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">
          <p className="flex items-start gap-1.5 font-semibold">
            <UiIcon name="warn" size={16} className="mt-0.5" />
            <span>{t("Nevieme, odkiaľ vyrážate, preto zatiaľ neukazujeme čas cesty autom ani autobusom.")}</span>
          </p>
          <button type="button" onClick={focusStart} className="font-semibold underline">
            {t("Zadať štart")}
          </button>
        </div>
      )}

      {noneFit && dayWord && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--radius-card)] bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">
          <p className="flex items-start gap-1.5 font-semibold">
            <UiIcon name="warn" size={16} className="mt-0.5" />
            <span>
              {date === today
                ? t("Dnes už za svetla nestihnete žiadny výlet. Ukazujeme všetky.")
                : t("Za svetla momentálne nestihnete žiadny výlet. Ukazujeme všetky.")}
            </span>
          </p>
          {date === today && (
            <button type="button" onClick={showTomorrow} className="font-semibold underline">
              {t("Pozrieť zajtra")}
            </button>
          )}
        </div>
      )}

      {visible.length === 0 && (
        <div className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-dashed border-[var(--border)] p-4 text-sm">
          <p>
            {listedAll.length === 0 ? t("S týmito filtrami nič nenachádzame.") : t("Tu nič nie je. Posuňte mapu alebo hľadajte inde.")}
          </p>
          <div className="flex flex-wrap gap-3">
            {filterCount > 0 && (
              <button type="button" onClick={() => { setGoalFilter([]); setDiffFilter([]); }} className="font-semibold text-[var(--accent)] underline">
                {t("Zrušiť filtre")}
              </button>
            )}
            {date === today && (
              <button type="button" onClick={showTomorrow} className="font-semibold text-[var(--accent)] underline">
                {t("Pozrieť zajtra")}
              </button>
            )}
          </div>
        </div>
      )}

      {pickedItem && (
        // Picked on the map: a bigger card that stays on top while the list scrolls under it.
        <div ref={pickedRef} className="sticky top-[calc(var(--topbar,0px)+var(--startbar,0px))] z-10 -mx-1 bg-[var(--background)] px-1 pt-1 pb-2">
          <TripCard
            item={pickedItem}
            dayWord={dayWord}
            transit={transit}
            active
            onClose={() => pickTrip(null)}
            onActive={setPointed}
            registerItem={registerItem}
          />
        </div>
      )}

      {cardList(listed)}

      {scoped.length > limit && (
        <button
          type="button"
          onClick={() => setPaging({ key: filterKey, n: limit + PAGE, from: listed.length })}
          className="w-fit self-center rounded-full border border-[var(--border)] bg-[var(--card-bg)] px-4 py-2 text-sm font-semibold text-[var(--accent)] transition-transform duration-150 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          {t("Ukázať ďalšie")}
        </button>
      )}

    </section>
  );

  return (
    <main className="flex flex-1 flex-col lg:h-dvh lg:flex-none lg:flex-row lg:overflow-hidden">
      <div ref={columnRef} className="mx-auto flex w-full max-w-[640px] flex-col gap-4 px-4 pt-4 pb-6 md:max-w-none md:px-6 lg:mx-0 lg:px-4 lg:w-[440px] lg:max-w-none lg:shrink-0 relative lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-y-contain">
        <PullSky season={season} />
        {/* The same flakes again behind the page (pale, as white vanishes on it), falling on past the header behind the
            start card and trips until they slip behind the map (Peter 1 Dec 2026). The header's own copy covers it up there.
            The last stretch fades, for a computer (no map in this column) or a list that pushes the map lower. */}
        {season === "zima" && (
          <div
            aria-hidden="true"
            className="snow-below pointer-events-none absolute inset-x-0 top-0 -z-10 overflow-hidden"
            style={{ height: SNOW_H, maskImage: "linear-gradient(#000 80%, transparent)", WebkitMaskImage: "linear-gradient(#000 80%, transparent)" }}
          >
            <HeaderSnow />
          </div>
        )}
        <SkyEdge colour={LAND[season].sky1} />
        <header className="relative -mx-4 -mt-4 md:max-lg:-mx-6 flex shrink-0 flex-col sm:overflow-hidden sm:rounded-b-[24px] lg:overflow-visible lg:rounded-none">
          {/* C257 (Peter 1 Dec 2026): the start card covered most of the scene. Phone: 40 px taller, mountains raised
              (his pick C), then tips lowered under the subtitle (paler snow was tried: it blended into the mountains). Computer: 85 px taller, mountains where they were (his pick A). Trees on the far hills
              in both, above the card. Same viewBox and sun, so SunPull fits both. */}
          <SeasonScene season={season} width={440} height={300} seed={11} sunX={HEADER_SUN_X} sunY={0.22} drop={0.15} onHills details={44} noSnow noSun className="absolute inset-0 h-full w-full lg:hidden" />
          <SeasonScene season={season} width={440} height={300} seed={11} sunX={HEADER_SUN_X} sunY={0.22} drop={0.2} onHills details={44} noSnow noSun className="absolute inset-0 hidden h-full w-full lg:block" />
          {season === "zima" && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <HeaderSnow />
            </div>
          )}
          {/* Computer: the taller header (C257) had brought the sun down behind "Kam na výlet?"; it sits in the clear sky on the right there (Peter 1 Dec 2026). */}
          <SunPull season={season} width={440} height={300} sunX={HEADER_SUN_X} sunY={0.22} sunXLg={0.8} sunYLg={0.2} moveRef={columnRef} />
          <nav aria-label={t("Hlavná navigácia")} className="relative flex items-center justify-between gap-3 px-4 md:max-lg:px-6 pt-[calc(1rem+env(safe-area-inset-top))]">
            <LangLink href="/" aria-label="Túruj" className="block">
              {/* Name only: the seasonal mark blends into the header scene. The hero sky is light in both themes, so dark ink always. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/turuj-wordmark.svg" alt="Túruj" width={61} height={26} className="h-[26px] w-auto" />
            </LangLink>
          </nav>
          <div className="relative flex flex-col gap-2 px-4 md:max-lg:px-6 pt-6 pb-[104px] text-[#14233b] lg:pb-[148px]">
            <h1 className="text-[2.15rem] leading-none font-extrabold tracking-tight">{t(HEADLINE)}</h1>
            {/* A slight shadow lifts the subtitle off the snowy peaks behind it; the big headline stays without (Peter 1 Dec 2026). */}
            <p className="max-w-[30ch] text-[15px] font-medium [text-shadow:0_1px_2px_rgba(20,35,59,.18),0_2px_10px_rgba(20,35,59,.22)]">{t("Výlety, z ktorých budete späť za svetla.")}</p>
          </div>
        </header>

        {/* Everything up to the list waits, unseen and untappable, until it stops changing (lib/homeSettle.ts). No box of its own: the layout is as without it. */}
        <div data-home-settle className="contents">
        <div className="relative z-[1] -mx-1 -mt-14 flex flex-col gap-3">
          <NextPlanStrip />
          <StartChip />
        </div>

        {/* Known trips on the first phone screen, above the search (C155). Hidden while searching. */}
        {words.length === 0 && (
          <KnownTripsStrip items={listedAll} month={Number((date ?? today ?? builtOn).slice(5, 7))} hasStart={!!start} transit={transit} />
        )}

        <TownButton start={start} knownTowns={knownTowns} />

        {words.length === 0 && <AllTripsLink />}

        {startReady && !start && <StartReminder />}

        {/* Search, filters and Mapa / Zoznam stay on top while the map fills the screen. */}
        <div ref={searchRowRef} className="sticky top-[calc(var(--topbar,0px)+var(--startbar,0px))] z-20 -mx-4 px-4 py-2 md:max-lg:-mx-6 md:max-lg:px-6 lg:static lg:mx-0 lg:p-0">
          {tools}
        </div>

        {/* Kedy + S deťmi (A33): the list's times follow the day and the kids' pace. */}
        <HomeChips />

        {!isDesktop && (
          // A card with gutters: a thumb beside it still scrolls the page past the map.
          <div
            ref={mapCardRef}
            {...(fullMap ? { role: "dialog", "aria-modal": true, "aria-label": t("Celá mapa") } : {})}
            className={
              fullMap
                ? "fixed inset-0 z-50 bg-[var(--background)] pt-[env(safe-area-inset-top)] outline-none"
                : "relative h-[58vh] max-h-[560px] min-h-[340px] md:max-h-[720px] overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)]"
            }
          >
            {map}
            {/* Icon only, like the step maps: the labelled button was too big over the home map (Peter, 15 Nov, C169). */}
            <MapExpandButton full={fullMap} onClick={() => setFullMap((v) => !v)} small />
          </div>
        )}

        {list}
        </div>

        <SiteFooter />
        <AppBar hidden={isDesktop || fullMap || !!sheet} />
        <HideBar hide={fullMap || !!sheet} />
      </div>

      {isDesktop && <div className="sticky top-0 h-dvh flex-1 border-l border-[var(--border)]">{map}</div>}
    </main>
  );
}

function GoalTile({ goal, size }: { goal: DestinationKind; size: number }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-lg text-white"
      style={{ background: GOAL_COLOUR[goal], width: size, height: size }}
      // Constant markup from lib/kindIcons.ts, no user data.
      dangerouslySetInnerHTML={{ __html: kindSvg(goal, Math.round(size * 0.62)) }}
    />
  );
}

function MenuTitle({ children }: { children: React.ReactNode }) {
  return <h4 className="mx-2 mt-2 mb-1 text-[11px] font-bold tracking-wide text-[var(--muted)] uppercase">{children}</h4>;
}

function MenuRow({ id, selected = false, icon, title, note, onClick }: { id?: string; selected?: boolean; icon: React.ReactNode; title: string; note: string; onClick: () => void }) {
  return (
    <button
      type="button"
      id={id}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg p-2 text-left hover:bg-[var(--segment-bg)] ${selected ? "bg-[var(--segment-bg)] ring-1 ring-[var(--accent)]" : ""}`}
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--segment-bg)] text-[var(--muted)]">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{title}</span>
        <span className="block truncate text-xs text-[var(--muted)]">{note}</span>
      </span>
    </button>
  );
}

/** The trip in a preview: name, what and where, how long. */
function MiniCard({ item }: { item: TripCardItem }) {
  const t = useT();
  const lang = useLang();
  const { trail } = item.detail;
  const goal = trail.goal ?? "ine";
  // The visited mark here too (Peter, 26 Nov 2026): the card that pops up over the map is the same place as its list card.
  const visited = useVisitedTrips().has(trail.slug);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-3 pr-8">
      <span className="relative shrink-0">
        <GoalTile goal={goal} size={44} />
        {visited && <CardVisitMark className="absolute -top-1.5 -left-1.5 grid ring-1 ring-[#14233b]/15" />}
      </span>
      <div className="min-w-0">
        <h3 className="text-lg leading-tight font-bold">
          {trail.name}
          {visited && <span className="sr-only"> ({t("boli ste tu")})</span>}
        </h3>
        <p className="text-[13px] text-[var(--muted)]">
          {t(GOAL_LABEL[goal])}
          {trail.region_name ? ` · ${regionIn(lang, trail.region_name)}` : ""}
        </p>
        <p className="font-data mt-1 flex flex-wrap gap-x-3 text-sm font-semibold">
          {item.carMin !== null && (
            <span className="inline-flex items-center gap-1">
              <UiIcon name="car" size={14} />
              {item.driveApprox ? "~" : ""}
              {formatDurationShort(item.carMin)}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <UiIcon name="boot" size={14} />
            {formatDurationShort(item.hikeMin)}
          </span>
          <span>{formatKm(item.walkM, useLang())}</span>
          <span>{t(DIFFICULTY_LABEL[trail.difficulty])}</span>
        </p>
        </div>
      </div>
      {/* Closed: the most important thing on the pop-up over the map (Peter, 31 Dec 2026), so the card's full width
          and bigger text, not squeezed under the facts ("I don't like how small it is"). */}
      {item.closed && (
        // Two planned rows, not one that wraps; the sign centred on both (Peter 31 Dec: 17 px was "a little big").
        <p className="flex items-center gap-2 rounded-xl bg-[var(--danger-bg)] px-3 py-2 text-[var(--danger)]">
          <UiIcon name="warn" size={17} className="shrink-0" />
          <span className="flex flex-col">
            <span className="text-[15px] leading-tight font-bold">{(item.closedText ?? t("Momentálne uzavretý")).split(" · ")[0]}</span>
            {item.closedText?.includes(" · ") && (
              <span className="text-[13.5px] leading-tight font-semibold">
                {item.closedText.split(" · ")[1].charAt(0).toUpperCase() + item.closedText.split(" · ")[1].slice(1)}
              </span>
            )}
          </span>
        </p>
      )}
    </div>
  );
}

function OtherTrips({ title, items, onPick }: { title: string; items: { item: TripCardItem; note: string | null }[]; onPick: (slug: string) => void }) {
  const t = useT();
  return (
    <div className="border-t border-[var(--border)] pt-2">
      <p className="text-xs font-semibold text-[var(--muted)]">{title}</p>
      {items.map(({ item, note }) => {
        const { trail } = item.detail;
        return (
          <button key={trail.slug} type="button" onClick={() => onPick(trail.slug)} className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left hover:bg-[var(--segment-bg)]">
            <GoalTile goal={trail.goal ?? "ine"} size={28} />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold">{trail.name}</span>
              <span className="block text-xs text-[var(--muted)]">
                {note ? `${note} · ` : ""}
                {formatDurationShort(item.hikeMin)} · {t(DIFFICULTY_LABEL[trail.difficulty])}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The map key: the five popularity levels as on the map, the quiet two dotted and dashed. */
function PopularityKey() {
  return (
    <svg width="56" height="8" viewBox="0 0 56 8" className="block">
      {POPULARITY_RAMP.map((c, p) => (
        <line
          key={c}
          x1={p * 11.5 + 1}
          x2={p * 11.5 + 9}
          y1="4"
          y2="4"
          stroke={c}
          strokeWidth={1.6 + 0.6 * p}
          strokeLinecap={p === 0 ? "round" : "butt"}
          strokeDasharray={p === 0 ? "0.1 3" : p === 1 ? "3 2" : undefined}
        />
      ))}
    </svg>
  );
}

/**
 * No start yet and the start card scrolled away (Peter, 2026-10-28: D1): a slim bar above the search,
 * "Vyrážate z: nevybraté · Vybrať štart", back to the card with its search box ready.
 */
function StartReminder() {
  const t = useT();
  const [away, setAway] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = document.querySelector("[data-start-chip]");
    if (!card) return;
    const io = new IntersectionObserver(([e]) => setAway(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(card);
    return () => io.disconnect();
  }, []);
  // Phone: once the start card scrolls away, the reminder sits straight at the top of the screen
  // (under the top bar) instead of popping up above the trip search (Peter, 2026-11-02). Things
  // stuck to the top (the search row, a picked trip) move down under it by --startbar.
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    const el = barRef.current;
    if (!away || !el) {
      root.setProperty("--startbar", "0px");
      dockMoved();
      return;
    }
    const phone = window.matchMedia(NARROW_QUERY);
    const apply = () => {
      root.setProperty("--startbar", phone.matches ? `${el.offsetHeight}px` : "0px");
      dockMoved();
    };
    apply();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(apply);
    ro?.observe(el);
    phone.addEventListener("change", apply);
    return () => {
      ro?.disconnect();
      phone.removeEventListener("change", apply);
      root.setProperty("--startbar", "0px");
      dockMoved();
    };
  }, [away]);
  // Appearing, the card pops a little as it slides down.
  useEffect(() => {
    if (away) pop(barRef.current?.firstElementChild);
  }, [away]);
  // Always there (off screen above) so it slides in and moves with the top bar by transform
  // instead of popping up and jumping (Peter, 2026-11-03: "laggy/glitchy").
  return (
    <div
      ref={barRef}
      aria-hidden={!away}
      inert={!away}
      style={{ transform: away ? "translateY(var(--topbar, 0px))" : "translateY(-110%)", opacity: away ? 1 : 0, transitionTimingFunction: "var(--dock-ease, ease)" }}
      className="pointer-events-none fixed inset-x-0 top-0 z-30 px-3 pt-2 pb-1 transition-[transform,opacity] duration-[280ms] will-change-transform motion-reduce:transition-none lg:hidden"
    >
      <div className="pointer-events-auto mx-auto flex max-w-[640px] items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-3 py-2 shadow-[var(--shadow-float)] md:max-w-none">
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-[11.5px] text-[var(--muted)]">{t("Vyrážate z")}</span>
          <strong className="block truncate text-sm text-[var(--accent)]">{t("nevybraté")}</strong>
        </span>
        <button
          type="button"
          onClick={() => {
            const card = document.querySelector("[data-start-chip]");
            card?.scrollIntoView({ block: "start", behavior: smoothScroll() });
            // Ready to type once it is back in view.
            setTimeout(() => (document.querySelector("[data-start-search]") as HTMLInputElement | null)?.focus({ preventScroll: true }), 450);
          }}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-sm font-bold text-[var(--accent-contrast)]"
        >
          <UiIcon name="pin" size={15} />
          {t("Vybrať štart")}
        </button>
      </div>
    </div>
  );
}

/**
 * Phones (globals.css .sky-edge; the home-screen app and Safari alike): iOS paints the strip behind the clock
 * itself, in a colour it takes from what touches the top of the page, and fades it into the
 * page. With nothing there it took the grey page colour and laid a haze over the sky (Peter,
 * 2026-11-04; the page starts below the clock there, safe-area-inset-top is 0). A thin fixed
 * band in the sky's own top colour gives it the right colour; gone once you scroll.
 */
/** Snow height in page pixels: down to about the phone map's top edge. */
const SNOW_H = 880;

/**
 * Falling snow over the home header and, a second copy, behind the page below it (drawn in page pixels so both
 * line up). Every flake falls the whole way, from above the picture to behind the map, so none vanishes mid-air
 * (Peter 1 Dec 2026). Staggered starts spread them out. They move by CSS transform, not SVG <animate>: 140 flakes
 * changing cy every frame kept iPhone Safari laying the page out mid-scroll, and the page crept on after a swipe
 * at the snow's speed (Peter 22 Dec 2026).
 */
function HeaderSnow() {
  const r = seeded(13);
  let flakes = "";
  for (let i = 0; i < 70; i++) {
    const x = (r() * 440).toFixed(1);
    const rad = (0.9 + r() * 1.3).toFixed(1);
    const dur = SNOW_H / (14 + r() * 10);
    flakes += `<circle class="mt-flake mt-fall" cx="${x}" cy="-8" r="${rad}" fill="#fff" opacity=".9" style="--fall:${SNOW_H + 16}px;--dur:${dur.toFixed(1)}s;--delay:-${(r() * dur).toFixed(1)}s"/>`;
  }
  return (
    <svg
      viewBox={`0 0 440 ${SNOW_H}`}
      preserveAspectRatio="xMidYMin slice"
      className="absolute inset-x-0 top-0 w-full"
      style={{ height: SNOW_H }}
      // Generated from constants, no user data.
      dangerouslySetInnerHTML={{ __html: flakes }}
    />
  );
}

function SkyEdge({ colour }: { colour: string }) {
  const [top, setTop] = useState(true);
  useEffect(() => {
    // Same "top" as the phone top bar (8 px), so the band is back the moment the bar turns see-through.
    const on = () => setTop(window.scrollY <= 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  // Scrolled away it turns the page colour instead of hiding: iOS keeps the last colour it read
  // while scrolling, and with nothing at the top the strip stayed sky blue over the rest of the
  // page (Peter, 2026-11-05). iOS reads it during the scroll, so the change reaches the strip.
  const c = top ? colour : "var(--background)";
  // At the top it lies over the (see-through) phone top bar, so iOS finds the sky there and not the
  // bar; scrolled, under it, so the white bar coming in on the way up shows (Peter, 2026-11-05).
  return (
    <>
      <div aria-hidden="true" className="sky-edge" style={{ background: `linear-gradient(${c}, ${c} 25%, transparent)`, zIndex: top ? 41 : undefined }} />
      {/* Scrolled, the whole strip behind the clock gets the page colour, above the start reminder and the search
          row: the iPhone app runs edge to edge and the trip cards showed through under the clock (Peter, 22 Dec
          2026). Its height is the clock inset, 0 in Safari, so the browser is unchanged. */}
      {!top && <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[35] h-[env(safe-area-inset-top)] bg-[var(--background)] lg:hidden" />}
    </>
  );
}

/**
 * Brings the picked card (and its "Otvoriť výlet") into view, then looks again a few times over 1.5 s and scrolls
 * the rest of the way if it isn't all on the screen: the card gets its last lines (drive time, stops) after the
 * first scroll, and after scrolling the list down and back up a pick could leave the button below the edge
 * (Peter, 18 Nov). The visitor's own wheel, finger or key ends it.
 */
function revealPicked(ref: { current: HTMLElement | null }) {
  ref.current?.scrollIntoView({ block: "nearest", behavior: smoothScroll() });
  let quit = false;
  const evs = ["wheel", "touchstart", "keydown", "mousedown"];
  const stop = () => {
    quit = true;
    for (const ev of evs) window.removeEventListener(ev, stop);
  };
  for (const ev of evs) window.addEventListener(ev, stop, { passive: true });
  const check = (left: number) => {
    const el = ref.current;
    if (quit || !el) return stop();
    let box: HTMLElement | null = el.parentElement;
    while (box && box !== document.body && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
    const scroller = box && box !== document.body ? box : null;
    const r = el.getBoundingClientRect();
    const edge = Math.min(window.innerHeight, scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight);
    const top = scroller ? scroller.getBoundingClientRect().top : 0;
    // Short of the edge: scroll by what is missing, but never so far that the card's top leaves the screen.
    const by = Math.min(r.bottom - edge, r.top - top);
    if (by > 1) {
      if (scroller) scroller.scrollBy({ top: by, behavior: "instant" });
      else window.scrollBy({ top: by, behavior: "instant" });
    }
    if (left > 0) setTimeout(() => check(left - 1), 250);
    else stop();
  };
  setTimeout(() => check(4), 500);
}

/** The phone's bottom bar steps aside while the map fills the screen or a trip preview sheet is open (C318). */
function HideBar({ hide }: { hide: boolean }) {
  useHideTabBar(hide);
  return null;
}
