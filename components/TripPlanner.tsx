"use client";

import { UiIcon } from "@/components/UiIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { outsideDaylight } from "@/lib/dayPlan";
import type { Verdict } from "@/lib/dayPlan";
import { addDaysIso, dayAfterNa, dayStrip, floorTo5, longDay, planTooLong, shortDate } from "@/lib/days";
import { badDays } from "@/lib/weather";
import { collectPlanWarnings } from "@/lib/planWarnings";
import { PlanDayProvider } from "@/lib/planDay";
import { stopsAdvice } from "@/lib/stopsAdvice";
import type { PlanDay } from "@/lib/planDay";
import { formatDuration, formatDurationShort, formatTime, stopLabel } from "@/lib/format";
import { haversineM } from "@/lib/geo";
import { walkThereMinutes } from "@/lib/walkThere";
import { formatKm, walkMinutes } from "@/lib/walkFacts";
import { fitOnMap } from "@/lib/mapFocus";
import { SHARE_PARAMS, parkingPlace, readLinkDay, readSharedPlan } from "@/lib/links";
import { track } from "@/lib/analytics";
import type { SharedPlan, WalkRoute } from "@/lib/links";
import { useTripSettings } from "@/lib/tripSettings";
import { useTripPlan } from "@/lib/useTripPlan";
import { useUserLocation } from "@/lib/userLocation";
import { clock, clockShort, hourOf, zonedDate } from "@/lib/zoned";
import type { BBox, Closure, LatLng } from "@/lib/types";
import { KidsRow } from "@/components/FilterChips";
import { KedyBody, kedySummary, kedyWarnings } from "@/components/KedyStep";
import type { KedyProps } from "@/components/KedyStep";
import { hasLeg, latestSetStart } from "@/lib/kedyTimeline";
import { NavHandoff } from "@/components/NavHandoff";
import { AppPromo, SaveTripButton, SharedSave, TripHandoff, useTripSave } from "@/components/SaveTripButton";
import type { ShareInfo } from "@/components/ShareButton";
import { PlanStep, PlanStepsProvider, PlanWarningsRecap, STEP_CARD, StepInfo } from "@/components/PlanStep";
import type { StepDef } from "@/components/PlanStep";
import { ParkingOptions, feeLabel, parkingTitle, summaryWalk } from "@/components/ParkingBlock";
import { NoStartNote, PlanStartAsk } from "@/components/PlanStartAsk";
import { tripsBehind } from "@/components/CameFrom";
import { StopsRow, publishTurnPlaces } from "@/components/StopsRow";
import { GoalStayRow } from "@/components/GoalStayRow";
import { SunArc } from "@/components/SunArc";
import { DayFacts } from "@/components/DayFacts";
import type { DayFact } from "@/components/DayFacts";
import { DayTicks } from "@/components/DayTicks";
import { DayMapLegend } from "@/components/DayMapLegend";
import { goalTime, trailColours } from "@/lib/dayClock";
import { clockMin, walkPosition } from "@/lib/lunch";
import { usePublishDay } from "@/lib/usePublishDay";
import { useFootPick, useTripAccess } from "@/components/TripAccess";
import { useTripWeather } from "@/components/WeatherBlock";
import { StopOptions, TransitHandoff, TransitLegs } from "@/components/TransitBlock";
import { TravelSwitch } from "@/components/TravelSwitch";
import { GOAL_WORDS, trimProfile, withApproach, withStops } from "@/lib/tripProfile";
import { LUNCH, STAY_MIN, keepStopsOf, stopsMinutes, useTripStops } from "@/lib/tripStops";
import { PLAN_CARD_ID } from "@/lib/nextPlan";
import { goalStayDefault, useGoalStay } from "@/lib/goalStay";
import type { LunchPick } from "@/components/StopsRow";
import type { PauseAt, TripProfile } from "@/lib/tripProfile";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import type { SavedTrail } from "@/lib/savedTrips";
import { useLeave } from "@/lib/usePresence";

interface Props extends ShareInfo {
  sun: LatLng | null;
  /** The trip's goal, for the weather up there. */
  goal: (LatLng & { ele: number | null; name: string }) | null;
  profile: TripProfile | null;
  gpxUrl: string | null;
  bbox: BBox | null;
  /** The main trip's slug of this place, and the route this page shows as step 1 names it; a saved plan keeps both for its visit. */
  place?: string;
  route?: string;
  /** The route's name as step 1 lists it ("Hlavná cesta"), for the day's facts; null at a place with one route. */
  routeName?: string | null;
  /** The trail's closure rules (empty when none is known). */
  closures?: Closure[];
  /** The trail itself, for the walking hand-off. */
  walk: WalkRoute;
  /** Top of the first card: the trail's facts and route choice. */
  intro?: ReactNode;
  /** Above it, the first thing under the photo: pick a route and start planning (components/PlanStarter.tsx). */
  starter?: ReactNode;
  /** After the plan card: the quiet "no closure data" note. */
  children?: ReactNode;
  /** Under the plan card, in the last card. */
  outro?: ReactNode;
  /** The visited row (components/VisitRow.tsx), the plan card's last row under Save. */
  visit?: ReactNode;
  /** "O výlete" (components/IntroRow.tsx): right under the day, the way back to the trip's intro page (Peter's pick H2, 2 Jan 2027). */
  introRow?: ReactNode;
  /** How many routes the trip has: with one there is no route choice, only a line of plain info. */
  routeCount?: number;
  /** The "Kadiaľ pôjdete" step (several routes only; components/RouteChoice.tsx). */
  routesStep?: ReactNode;
  /** A phone's map for the "Ako pôjdete" step, and for the "Zastávky po ceste" one. */
  accessMap?: ReactNode;
  placesMap?: ReactNode;
  /** The small map above the sun dial: the whole day on a map, with a walker that follows the dial (components/TripSheet.tsx). */
  dayMap?: ReactNode;
  /** The places on the way, with their "+" buttons (components/PoiList.tsx). */
  places?: ReactNode;
  /** The trip has places on or near the walk that can be added as stops. */
  hasPlaces?: boolean;
  /** The GPX download, an action of the "Navigácia a zdieľanie" card. */
  gpxAction?: ReactNode;
  /** The walk, kept with the saved trip for the trail screen ("Začať výlet"). */
  trail?: SavedTrail;
  /** The trip is in the Tatras: TANAP allows walking outside villages only from sunrise to sunset. */
  tanap?: boolean;
}

/** One of the page's three cards, set off from the darker page so each step reads on its own. */
// More air on a phone (Peter, 29 Nov 2026: "too much at once"; variant 2 of the spacing comparison), a notch less since
// 29 Dec 2026 ("a tiny bit too large"). The wide screen keeps its spacing.
const part =
  "flex flex-col gap-[18px] rounded-[var(--radius-card)] border border-[var(--card-edge)] bg-[var(--card-bg)] p-[18px] shadow-[var(--shadow-card)] lg:gap-4 lg:p-4";


/**
 * The trip page in three cards: the plan (start, travel, day and time), the day itself
 * (sun dial, times, weather, a warning only when the start is too late), then getting there
 * (parking, map...) with Uložiť (main), share and navigation hand-offs.
 */
/** The meeting time on the shared day, as a moment. */
function meetingAt(date: string, hhmm: string): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  return zonedDate(y, mo, d, h, mi);
}

export function TripPlanner({ sun, goal, profile: routeProfile, gpxUrl, gpxAction = null, bbox, place, route, closures = [], walk, intro, children, outro, visit, introRow, routeCount = 1, routeName = null, routesStep, starter, accessMap, placesMap, dayMap, places, hasPlaces = false, trail, tanap = false, ...trip }: Props) {
  const { start } = useUserLocation();
  const { today, update, withKids } = useTripSettings();
  const t = useT();
  const lang = useLang();
  const { destination, rideTo, approachMin, trailStart, transit: transitAccess, noCar, noBus, parking, stop, skip, walkFrom, trailJoin, walk: onFoot, choose, pickStop, stopChoice, stopTotals, stopsPending, setWalking, custom, choice, stopPick: stopPicked } = useTripAccess();
  // A custom route's own closure rules (saved with it) count with the trip's, so a plan for a later day still warns.
  const dayClosures = useMemo(() => {
    const extra = (custom?.closures ?? []).filter((c) => !closures.some((o) => o.id === c.id));
    return extra.length ? [...closures, ...extra] : closures;
  }, [custom, closures]);
  // The walk from the parking (by car) or the stop (by train/bus) to the trail and back belongs to the day,
  // with or without a start: the walk back to the car must fit the light too. Parked up the trail, the
  // stretch below is skipped both ways.
  const baseHikeMin = onFoot.min;
  // A custom route walks its own way: the main route's profile (goal time, stay at the goal, lunch spot, places
  // passed) would place things on a path the walk doesn't take, so the day goes without one (review 23 Dec 2026).
  // With its heights saved, the custom route gets a profile of its own: its own goal (the trip's goal when it passes it,
  // else its best-known place) and no marking colours. Without them (older saves), no profile.
  const customProfile = useMemo<TripProfile | null>(() => {
    if (!custom?.ele || custom.ele.length < 2) return null;
    // Where on the walk each height is, for the day map's walker (Peter, 26 Dec 2026: it never showed on custom days).
    const line = custom.line ?? [];
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot((line[i][0] - line[i - 1][0]) * 0.67, line[i][1] - line[i - 1][1]));
    const total = cum[cum.length - 1] || 1;
    const posAt = (at: number): [number, number] | undefined => {
      if (line.length < 2) return undefined;
      const want = at * total;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < want) i++;
      const f = Math.max(0, Math.min(1, (want - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)));
      return [line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f, line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f];
    };
    const points = custom.ele.map(([at, ele]) => ({ ele, at, colour: null, pos: posAt(at) }));
    const share = custom.goalShare ?? (custom.closed || custom.back ? 0.5 : 1);
    let goalIndex = 0;
    points.forEach((p, i) => {
      if (Math.abs(p.at - share) < Math.abs(points[goalIndex].at - share)) goalIndex = i;
    });
    const own = custom.goalName === undefined || custom.goalName === trip.name;
    return { points, goalIndex, goalName: custom.goalName ?? trip.name, goalKind: own ? (routeProfile?.goalKind ?? "ine") : "ine", loop: custom.closed };
  }, [custom, routeProfile?.goalKind, trip.name]);
  const fullProfile = custom ? customProfile : routeProfile;
  // The walk to the trail comes first and last, so the goal time counts it too.
  const walkProfile = useMemo(() => {
    const trail = fullProfile && skip ? trimProfile(fullProfile, skip.skip_out, skip.skip_back) : fullProfile;
    return trail && withApproach(trail, approachMin / Math.max(1, baseHikeMin));
  }, [fullProfile, skip, approachMin, baseHikeMin]);
  // One plan for the whole page: saving and sharing use the same train times the sun dial shows.
  // A start this close to the trail can go on foot (Peter, 2026-10-22): Pešo next to Autom and Bus/vlak.
  const walkThere = start && trailStart ? walkThereMinutes(haversineM(start, trailStart)) : null;
  const [onFootChoice, setOnFoot] = useFootPick(trip.slug);
  const walking = onFootChoice && walkThere !== null;
  // The map, the parking card and the navigation follow: on foot there's no parking or stop to show.
  useEffect(() => setWalking(walking), [walking, setWalking]);
  // On foot there is no bus either: everything below reads `transit` as the ride actually taken.
  const transit = transitAccess && !walking;
  // Where the hike starts, as the calendar event's place: the stop by train or bus, else the parking, else the trail start.
  const calendarPlace = useMemo(() => {
    if (transit && stop) return { name: `${t("Zastávka")} ${stopLabel(stop.name)}`, location: stop.location };
    if (parking) {
      const own = parking.name.trim() !== "Parkovisko" ? parking.name.replace(/^parkovisko\s+/i, "").trim() : "";
      return { name: own ? `${t("Parkovisko")} ${own}` : `${t("Parkovisko")}, ${trip.name}`, location: parking.location };
    }
    return trailStart ? { name: trip.name, location: trailStart } : null;
  }, [transit, stop, parking, trailStart, trip.name, t]);
  // Time at the goal (C190): the kind's default, a guided tour's own number, or the visitor's; it lengthens the day like a stop.
  const goalKind = fullProfile?.goalKind ?? null;
  const stayDefault = goalKind ? goalStayDefault(goalKind, goal?.name) : null;
  const goalStay = useGoalStay(trip.slug, stayDefault?.min ?? 0);
  // A custom route stays at the goal only when it is the trip's own goal (a picked café isn't a summit to look round).
  const stayMin = goalKind && (!custom || customProfile?.goalName === trip.name) ? goalStay.min : 0;
  const tripPlan = useTripPlan(sun, rideTo, baseHikeMin, transitAccess, trip.slug, walking ? walkThere : null, stayMin);
  const { plan, date, time, driveMin, roadMin, driveApprox, driveStatus } = tripPlan;
  // A railway station by the trail shows the train sign; the ride itself is an estimate either way (no own timetable).
  const byTrain = transit && stop?.mode === "vlak";
  // The stops the group added stand on the walk where it passes them (lunch at the goal).
  const { stops, minutes: stopMin, setWay } = useTripStops(trip.slug);
  // Stops belong to this visit: opening another trip or the list forgets them (a saved trip keeps
  // its own copy); the route comparison and the loop of this trip keep them, and so does a trip the
  // back link can still lead back to.
  useEffect(() => keepStopsOf(trip.slug, tripsBehind()), [trip.slug]);
  // Walking time alone (the plan's time less the stops), and when the walk starts: the lunch break's
  // clock time maps onto the walk with these (Peter 2026-10-27: lunch when you want it, not only at the goal).
  const walkOnlyMin = Math.max(1, tripPlan.hikeMin - stopsMinutes(stops) - stayMin);
  const hikeStartMs = plan?.hikeStart.getTime() ?? null;
  const lunchTime = stops.find((s) => s.id === LUNCH.id)?.at;
  const lunchFrac = useMemo(() => {
    if (!walkProfile) return null;
    const goalAt = walkProfile.points[walkProfile.goalIndex].at;
    if (!lunchTime || hikeStartMs === null) return goalAt;
    const elapsed = clockMin(lunchTime) - clockMin(formatTime(new Date(hikeStartMs)));
    // The other pauses of the day: time spent at the ones before it doesn't move the walk on.
    const others = stops.flatMap((s) => {
      const place = s.id === LUNCH.id ? undefined : walkProfile.places?.find((p) => p.id === s.id);
      if (!place) return [];
      const way = place.back === null ? "tam" : (s.way ?? "tam");
      return [
        ...(way !== "spat" ? [{ at: place.out, min: s.min }] : []),
        ...(way !== "tam" && place.back !== null ? [{ at: place.back, min: s.min }] : []),
      ];
    });
    return walkPosition(elapsed, walkOnlyMin, [{ at: goalAt, min: stayMin }, ...others]);
  }, [walkProfile, lunchTime, hikeStartMs, stops, walkOnlyMin, stayMin]);
  // Places the walk passes only once, at the turn (under 10 min of walking between the two passes): no way
  // picker on their row, and a stop there counts once even if an older plan said both ways.
  const turnIds = useMemo(() => {
    if (!walkProfile || walkProfile.loop) return undefined;
    return (walkProfile.places ?? [])
      .filter((p) => p.back !== null && Math.abs(p.back - p.out) * walkOnlyMin < 10)
      .map((p) => p.id)
      .join(" ");
  }, [walkProfile, walkOnlyMin]);
  useEffect(() => {
    publishTurnPlaces(trip.slug, turnIds);
    return () => publishTurnPlaces(trip.slug, undefined);
  }, [trip.slug, turnIds]);
  useEffect(() => {
    const ids = turnIds?.split(" ") ?? [];
    for (const s of stops) if (s.way && s.way !== "tam" && ids.includes(s.id)) setWay(s.id, "tam");
  }, [turnIds, stops, setWay]);
  const profile = useMemo(() => {
    if (!walkProfile || (!stops.length && !stayMin)) return walkProfile;
    // The time at the goal first: arrive, look round, then lunch there if it's at the goal too.
    const atGoal: PauseAt[] = stayMin > 0 ? [{ at: walkProfile.points[walkProfile.goalIndex].at, min: stayMin, name: goal?.name ?? trip.name, goal: walkProfile.goalKind }] : [];
    const pauses = stops.flatMap((s): PauseAt[] => {
      // Lunch shows as food on the sun dial, like a buffet stop.
      if (s.id === LUNCH.id) return [{ at: lunchFrac ?? 0, min: s.min, name: s.name, kind: "obcerstvenie", icon: "restauracia" }];
      const place = walkProfile.places?.find((p) => p.id === s.id);
      if (!place) return [];
      const way = place.back === null ? "tam" : (s.way ?? "tam");
      return [
        ...(way !== "spat" ? [{ at: place.out, min: s.min, name: s.name, kind: place.kind, icon: place.icon }] : []),
        ...(way !== "tam" && place.back !== null ? [{ at: place.back, min: s.min, name: s.name, kind: place.kind, icon: place.icon }] : []),
      ];
    });
    return withStops(walkProfile, [...atGoal, ...pauses], tripPlan.hikeMin);
  }, [walkProfile, stops, tripPlan.hikeMin, lunchFrac, stayMin, goal?.name, trip.name]);
  // Lunch: times to pick, and food places (or huts) the walk passes around then.
  const lunch = useMemo<LunchPick | undefined>(() => {
    if (!walkProfile || hikeStartMs === null || !plan) return undefined;
    // On the clock: the walking time to there plus the other stops before it (lunch there replaces the break).
    const clock = (frac: number) => {
      const stood = stops.reduce((sum, s) => {
        const at = walkProfile.places?.find((p) => p.id === s.id)?.out;
        return at != null && at < frac ? sum + s.min : sum;
      }, walkProfile.points[walkProfile.goalIndex].at < frac ? stayMin : 0);
      return new Date(hikeStartMs + (frac * walkOnlyMin + stood) * 60000);
    };
    const goal = clock(walkProfile.points[walkProfile.goalIndex].at);
    const around = lunchFrac ?? 0;
    const near = 75 / walkOnlyMin;
    const foods = (walkProfile.places ?? [])
      .filter((p) => p.name && (p.kind === "obcerstvenie" || p.kind === "chata"))
      .map((p) => {
        // The pass closest to lunch: on the way there or back.
        const at = p.back !== null && Math.abs(p.back - around) < Math.abs(p.out - around) ? p.back : p.out;
        return { p, at, way: at === p.out ? ("tam" as const) : ("spat" as const) };
      })
      .filter((f) => Math.abs(f.at - around) <= near && !stops.some((s) => s.id === f.p.id))
      .sort((a, b) => Math.abs(a.at - around) - Math.abs(b.at - around))
      .slice(0, 3)
      .map(({ p, at, way }) => ({
        stop: { id: p.id, name: p.name!, min: (p.detour ?? 0) + STAY_MIN[p.kind], ...(walkProfile.loop ? {} : { way }) },
        kind: p.kind,
        icon: p.icon ?? "restauracia",
        time: formatTime(clock(at)),
      }));
    return { from: formatTime(plan.hikeStart), to: formatTime(plan.hikeEnd), goalTime: formatTime(goal), foods };
  }, [walkProfile, hikeStartMs, plan, walkOnlyMin, lunchFrac, stops, stayMin]);
  const [shared, setShared] = useState<SharedPlan | null>(null);
  const weather = useTripWeather(plan, trailStart, goal, walkProfile?.points[0]?.ele ?? null);
  // The day strip marks the days in the forecast whose walk (same start time) gets rain, snow, fog or storms.
  const dayWeather = useMemo(
    () => (plan && weather.strip ? badDays(weather.strip, plan.hikeStart, plan.hikeEnd, dayStrip(new Date()).map((d) => d.iso)) : undefined),
    [plan, weather.strip]
  );

  // One save for the page: the save block of the day card and the box of a friend's shared plan both use it.
  // A day on a custom route (Peter 23 Dec 2026): saved as a trip with that route's own line, so it sits with the
  // other trips and the trail screen walks it; no height profile is kept for it (the sun dial goes without).
  const customTrail = useMemo<SavedTrail | undefined>(() => {
    if (!custom?.line?.length) return undefined;
    const line = custom.line;
    const lons = line.map((p) => p[0]);
    const lats = line.map((p) => p[1]);
    return {
      path: line.map(([lon, lat]) => [lon, lat, null]),
      marking_runs: [],
      turnaround_index: !custom.closed && !custom.back ? line.length - 1 : custom.goalAt !== undefined && custom.goalAt < line.length ? custom.goalAt : Math.floor((line.length - 1) / 2),
      route: "okruh",
      // One way by car: the walk back to the car is counted in, so the trail screen's "be at the goal by" (the end of
      // the line) leaves time for it, on the safe side.
      duration_min: custom.min + (custom.closed || custom.back || custom.mode !== "car" ? 0 : (custom.backMin ?? 0)),
      goal: custom.goalName ?? custom.names?.[0] ?? trip.name,
      bbox: { sw: { lat: Math.min(...lats), lon: Math.min(...lons) }, ne: { lat: Math.max(...lats), lon: Math.max(...lons) } },
    };
  }, [custom, trip.name]);
  // Only what the day goes by: the car park by car, the stop by bus or train.
  const stayOwn = goalStay.changed ? goalStay.min : null;
  const access = useMemo(
    () => ({ parking: walking || transit ? 0 : choice, stop: transit ? stopPicked : null, walking, stay: stayOwn }),
    [walking, transit, choice, stopPicked, stayOwn]
  );
  const saving = useTripSave({
    slug: trip.slug,
    place,
    route: custom ? `${trip.slug}/vlastna` : route,
    name: trip.name,
    gpxUrl,
    bbox,
    sun,
    tripPlan,
    profile,
    trail: custom ? customTrail : trail && { ...trail, back_min: approachMin },
    custom,
    closures: dayClosures,
    weather,
    access,
  });

  // A shared link opens the sender's day, kids pace and parking or stop (once, then it's ours to change).
  // Friends leave from different places, so it brings a meeting time where the walk starts and this
  // page works out the departure from our own start. A link for a day already gone only says so.
  const [expired, setExpired] = useState<SharedPlan | null>(null);
  useEffect(() => {
    const fromLink = readSharedPlan(window.location.search);
    if (!today) return;
    if (!fromLink) {
      // A smart link (/vylet, written by an AI assistant or by hand) brings only the day and the kids pace.
      const ask = readLinkDay(window.location.search);
      if (!ask) return;
      const url = new URL(window.location.href);
      url.searchParams.delete(SHARE_PARAMS.date);
      url.searchParams.delete(SHARE_PARAMS.kids);
      window.history.replaceState(null, "", url.pathname + url.search);
      const date = ask.date && ask.date >= today ? ask.date : null;
      track("link_open", { trail: trip.slug, day: date !== null, kids: ask.withKids });
      update({ ...(date ? { date } : {}), ...(ask.withKids ? { withKids: true, easier: true } : {}) });
      return;
    }
    track("shared_open", { trail: trip.slug, expired: fromLink.date < today });
    window.history.replaceState(null, "", window.location.pathname);
    if (fromLink.date < today) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setExpired(fromLink);
      return;
    }
    setShared(fromLink);
    // Until the ride is known, the meeting time itself: the walk starts then.
    update({ date: fromLink.date, time: fromLink.meet ?? fromLink.time, withKids: fromLink.withKids, ...(fromLink.withKids ? { easier: true } : {}) });
    if (fromLink.transit) pickStop(fromLink.pick);
    else choose(fromLink.pick);
    // Once per link: the trip's own setters and slug don't change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, update]);

  // Leave so the walk starts at the meeting time: the meeting time minus our own ride, to the 5 minutes
  // before. Kept in step while the ride loads; a time picked by hand ends it.
  const meet = useMemo(() => (shared?.meet && date === shared.date ? meetingAt(shared.date, shared.meet) : null), [shared, date]);
  const [anchored, setAnchored] = useState<string | null>(null);
  // By train the ride depends on the departure (another train), so a few rounds at most, never a loop.
  const [rounds, setRounds] = useState(0);
  const following = meet !== null && (anchored === null || anchored === time) && rounds < 4;
  useEffect(() => {
    if (!following || !plan || tripPlan.loading) return;
    const ride = plan.hikeStart.getTime() - plan.segments[0].start.getTime();
    const leave = clock(floorTo5(new Date(meet.getTime() - ride)));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAnchored(leave);
    if (leave === time) return;
    setRounds((n) => n + 1);
    update({ time: leave });
  }, [following, plan, tripPlan.loading, meet, time, update]);

  const hasDrive = driveMin !== null;
  // The day map above the sun dial reads the same plan (lib/dayClock.ts).
  usePublishDay({ plan, profile, fullProfile, skip, approachShare: approachMin / Math.max(1, baseHikeMin), mode: walking ? "foot" : transit ? (byTrain ? "train" : "bus") : "car", startName: start ? (start.label.trim() ? t(start.label.split(",")[0]) : t("Vaša poloha")) : null });
  // The walk starts where the ride ends: the parking (or the trail start, with no parking) or the stop.
  const walkStart = walking ? start : (walkFrom ?? destination);
  const latest = plan ? floorTo5(plan.latestStart) : null;
  const latestPassed = latest && date === today && latest < new Date();

  // Only when the chosen start oversteps: one plain warning under the day, nothing otherwise.
  const late = plan !== null && (plan.verdict === "tight" || plan.verdict === "after-sunset" || plan.verdict === "after-dusk");
  // Too long for the day's light: even leaving at first light (or before EARLIEST_DEPARTURE_HOUR) won't do.
  const tooLong = plan !== null && planTooLong(plan, driveMin);

  // A time picked by hand that is far off a usual day out (back only in the dark, or leaving in the
  // middle of the night) is asked about once: change it to the latest good start, or keep it.
  // `asked` is the stored time (what `time` is compared with); `confirm` is what the person typed, for the question (the same time).
  const [asked, setAsked] = useState<string | null>(null);
  const [askedWalk, setAskedWalk] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const unusual =
    plan !== null &&
    !tripPlan.loading &&
    (plan.verdict === "after-dusk" || hourOf(plan.segments[0].start) < UNUSUAL_BEFORE_HOUR);
  useEffect(() => {
    if (!asked || asked !== time) return;
    // Wait for the typing (and the route) to settle; the question is about the final time.
    const timer = setTimeout(() => {
      if (unusual) setConfirm(askedWalk ?? asked);
      setAsked(null);
    }, 800);
    return () => clearTimeout(timer);
  }, [asked, askedWalk, time, unusual]);
  // The Kedy step speaks in the time you LEAVE HOME when a leg comes before the walk (a drive, or the way to the stop), else in
  // the walk start (Peter, 2026-11-13; the 12 Nov walk-start rule made people subtract the drive). That is the stored time itself.
  const leg = plan !== null && hasLeg(plan);
  const betterSet = plan && !tooLong && !latestPassed ? clock(latestSetStart(plan)) : null;
  const latestSet = plan ? clockShort(latestSetStart(plan)) : "";

  // The plan's four choices, each folded to its current pick (components/PlanStep.tsx).
  // A trip with one route has no route choice: its numbers are plain info and the steps count on.
  const routeChoice = routeCount > 1;
  // Peter, 2026-11-12: route, then the rest, Kedy last (the whole day is known there). 17 Dec 2026: access before
  // stops. Without a route choice the first numbered step is access. (Kedy first was tried on 29 Nov 2026 and dropped: without a route
  // you can't know how much of the day the trip takes; Peter may come back to it.)
  // Peter, 2026-12-17: how you get there (the car park) comes before the stops, since the car park changes the route.
  const accessN = routeChoice ? 2 : 1;
  const placesN = accessN + 1;
  // A custom route already holds its start and its points: no car park or stops steps (Peter, 26 Dec 2026).
  const whenN = custom ? accessN : placesN + 1;
  const dayWord = !date ? "…" : date === today ? t("Dnes") : today && date === addDaysIso(today, 1) ? t("Zajtra") : longDay(date, lang);
  const accessSummary = walking
    ? t("Pešo")
    : transit
      ? `${t(stop?.mode === "vlak" ? "Vlakom" : "Autobusom")} · ${stop ? `${t("zastávka")} ${stopLabel(stop.name)}` : t("bez zastávky")}`
      : `${t("Autom")} · ${parking ? [parkingTitle(parking.name, t, true), summaryWalk(parking, lang), feeLabel(parking, lang)].filter(Boolean).join(", ") : t("bez parkoviska")}`;
  const steps: StepDef[] = [
    ...(routeChoice ? [{ id: "route", n: 1, title: t("Kadiaľ pôjdete"), open: true, fit: "routes" as const }] : []),
    ...(custom
      ? []
      : [
          { id: "access", n: accessN, title: t("Ako pôjdete"), open: !routeChoice, fit: "access" as const },
          { id: "places", n: placesN, title: t("Zastávky a prestávky"), fit: "places" as const },
        ]),
    { id: "when", n: whenN, title: t("Kedy") },
  ];
  // The recap "Pred odchodom skontrolujte": every warning the steps show now, in their own words, each with the step that fixes it.
  // Closures are not repeated: the red line next to Uložiť (ClosureGuard) already says it where it is acted on.
  const ready = plan !== null && !tripPlan.loading;
  const lateRow = ready && (late || !!latestPassed);
  const tanapLate = ready && tanap ? outsideDaylight(plan) : null;
  const lateFor = lateRow
    ? (latestStart: string) => lateText(plan.verdict, { latestPassed: !!latestPassed, tooLong, startWord: t(leg ? "Vyrazte" : "Začnite túru"), latest: latestStart }, lang)
    : null;
  const kedyProps: KedyProps = {
    plan,
    loading: tripPlan.loading,
    weather,
    dayWeather,
    dayWord,
    transit,
    walking,
    stopMode: stop?.mode ?? null,
    lateText: lateFor,
    latestPassed: !!latestPassed,
    tooLong,
    tanapLate,
    sun,
    closures: dayClosures,
    driveNote: driveStatus === "loading" && !walking ? (transit ? t("Počítame cestu na zastávku…") : t("Počítame cestu autom…")) : null,
    onTyped: (hhmm) => {
      setAskedWalk(hhmm);
      setAsked(hhmm);
    },
  };
  const kedy = kedySummary(kedyProps, t, lang);
  const warnings = collectPlanWarnings([
    // Kadiaľ pôjdete / Ako pôjdete: no car park at this route's start (another route can fix it), no stop, no train back.
    noCar && { key: "no-car", step: routeChoice ? "route" : "access", tone: "warn", text: `${t("Autom sa sem nedá.")} ${t("Pri štarte tejto cesty nie je kde nechať auto, preto plánujeme cestu autobusom alebo vlakom. Ak chcete ísť autom, vyberte inú cestu s parkoviskom.")}` },
    ready && transit && !stop && { key: "no-stop", step: custom ? "route" : "access", tone: "warn", text: t("Pri začiatku trasy sme nenašli zastávku vlaku ani autobusu. Táto túra je lepšia autom.") },
    // Kedy: the step's own warnings, in its words (departure times with a leg, else walk-start times).
    // One no time fixes (frost all day) has no step: no "Upraviť v kroku 4" for it.
    ...kedyWarnings(kedyProps, t, lang, null).map((w) => ({ key: w.key, step: w.stuck ? "none" : "when", tone: w.tone, text: w.text })),
  ]);

  // Car, bus or on foot changes what the "how you get there" map shows: the big map frames it again.
  const wayKey = `${transit}-${walking}`;
  const lastWay = useRef(wayKey);
  useEffect(() => {
    if (lastWay.current === wayKey) return;
    lastWay.current = wayKey;
    fitOnMap("access");
  }, [wayKey]);
  // The chosen day for the steps before Kedy (route notes, stops' return time): lib/planDay.tsx.
  const planDay: PlanDay = {
    plan,
    loading: tripPlan.loading,
    dayWord,
    dayNa: !date ? "" : date === today ? t("dnes") : today && date === addDaysIso(today, 1) ? t("zajtra") : dayAfterNa(date, lang),
    stopMin,
    leadMs: plan ? plan.hikeStart.getTime() - plan.segments[0].start.getTime() : 0,
    setStart: (hhmm) => {
      if (date) update({ time: hhmm });
    },
  };
  // On a friend's plan: the way to a trip of one's own (C202).
  const ownTrip = (
    <p>
      <LangLink href="/" onClick={() => track("own_trip_link", { trail: trip.slug })} className="inline-flex min-h-6 items-center gap-0.5 font-semibold underline">
        {t("Naplánujte si vlastný výlet")}
        <UiIcon name="chev" size={14} />
      </LangLink>
    </p>
  );
  const stopsWord = t(stops.length === 1 ? "{n} zastávka" : stops.length < 5 ? "{n} zastávky" : "{n} zastávok", { n: stops.length });

  // "Váš deň" on a phone (Peter's pick R2, 22 Dec 2026): the trip's facts, each opening the step that sets it.
  const legMin = plan ? Math.round((plan.hikeStart.getTime() - plan.segments[0].start.getTime()) / 60000) : 0;
  const dayFacts: DayFact[] = [
    {
      key: "walk",
      icon: "boot",
      main: (
        <>
          <span className="whitespace-nowrap">
            <b className="font-data">{formatDuration(walkMinutes(onFoot, withKids))}</b> {t("chôdze")}
          </span>{" "}
          · <span className="font-data whitespace-nowrap">{formatKm(onFoot.m, lang)}</span> · <span className="font-data whitespace-nowrap">+{onFoot.ascentM} m</span>
        </>
      ),
      sub: [custom ? t("Vlastná trasa") : routeChoice ? routeName : null, withKids ? t("s deťmi") : null].filter(Boolean).join(" · ") || undefined,
      step: routeChoice ? "route" : undefined,
    },
    {
      key: "access",
      icon: walking ? "walker" : transit ? (byTrain ? "train" : "bus") : "car",
      main:
        legMin > 0 ? (
          <>
            <b className="font-data">{formatDuration(legMin)}</b> {t(walking ? "pešo" : transit ? (byTrain ? "vlakom" : "autobusom") : "autom")}
          </>
        ) : (
          t(walking ? "Pešo" : transit ? (byTrain ? "Vlakom" : "Autobusom") : "Autom")
        ),
      sub: walking
        ? t("Pešo zo štartu")
        : transit
          ? stop
            ? `${t("zastávka")} ${stopLabel(stop.name)}`
            : t("bez zastávky")
          : parking
            ? [parkingTitle(parking.name, t, true), summaryWalk(parking, lang), feeLabel(parking, lang)].filter(Boolean).join(", ")
            : t("bez parkoviska"),
      step: custom ? undefined : "access",
    },
    {
      key: "places",
      icon: "cup",
      main: goalKind ? (
        <>
          <b className="font-data">{formatDurationShort(stayMin)}</b> {t("v cieli")}
          {stops.length > 0 && (
            <>
              {" "}
              · {stopsWord} <span className="font-data">+{formatDurationShort(stopMin)}</span>
            </>
          )}
        </>
      ) : stops.length > 0 ? (
        <>
          {stopsWord} · <b className="font-data">+{formatDurationShort(stopMin)}</b>
        </>
      ) : (
        t("Bez zastávok")
      ),
      sub: stops.length > 0 ? stops.map((s) => (s.id === LUNCH.id ? t("obed") : (walkProfile?.places?.find((p) => p.id === s.id)?.name ?? ""))).filter(Boolean).join(", ") : t("bez prestávky po ceste"),
      step: custom ? undefined : "places",
    },
  ];
  const dayLine = date ? (date === today || (today && date === addDaysIso(today, 1)) ? `${dayWord} · ${shortDate(date, lang)}` : dayWord) : dayWord;

  return (
    <div data-plan-root className="flex flex-col gap-4">
      {starter}
      {/* The trip's facts: what it is, how others found it, a shorter way and closures. The choices are in the plan card below. */}
      <section data-plan-intro aria-label={t("Plán výletu")} className={part}>
        {intro}

        {shared && (
          <div className="flex flex-col gap-2 rounded-[var(--radius-card)] bg-[var(--accent-soft)] p-4 text-sm">
            <p>
              <strong>{t("Plán od kamaráta")}</strong> · {longDay(shared.date, lang)}
              {shared.withKids ? t(", s deťmi") : ""}
            </p>
            {shared.meet ? (
              <>
                <p>
                  <strong className="font-data text-base">{shared.meet.replace(/^0/, "")}</strong> {t("stretnutie")}{" "}
                  {shared.transit && stop ? t("na zastávke {stop}", { stop: stopLabel(stop.name) }) : !transit && parking ? parkingPlace(parking.name, lang) : t("na začiatku trasy")}
                </p>
                <p className="text-[var(--muted)]">
                  {!start
                    ? t("Zadajte hore, odkiaľ vyrážate, a ukážeme, kedy vyraziť.")
                    : following
                      ? t("Odchod nižšie je zo štartu {start}, aby ste tam boli o {time}.", { start: t(start.label.split(",")[0]), time: shared.meet.replace(/^0/, "") })
                      : t("Čas odchodu ste zmenili, nižšie je podľa vás.")}
                </p>
              </>
            ) : (
              <p className="text-[var(--muted)]">{t("Odchod {time} z miesta kamaráta, nižšie je prepočítaný z vášho.", { time: shared.time ?? "" })}</p>
            )}
            <SharedSave saving={saving} plan={plan} sun={sun} closures={dayClosures} where={calendarPlace} />
            {ownTrip}
          </div>
        )}

        {expired && (
          <div className="flex flex-col gap-2 rounded-[var(--radius-card)] bg-[var(--accent-soft)] p-4 text-sm">
            <p>
              {t("Plán od kamaráta bol na")} <strong>{dayAfterNa(expired.date, lang)}</strong>{t(", ten deň už prešiel. Nižšie si vyberte nový deň.")}
            </p>
            {ownTrip}
          </div>
        )}
      </section>

      {confirm && plan && (
        <UnusualTime
          time={confirm}
          text={
            late || latestPassed
              ? lateText(plan.verdict, { latestPassed: !!latestPassed, tooLong, startWord: t(leg ? "Vyrazte" : "Začnite túru"), latest: latestSet }, lang)
              : t("To je uprostred noci, cesta by začínala po tme. Nemysleli ste ráno?")
          }
          better={late || latestPassed ? betterSet : NIGHT_FIX}
          onBetter={() => {
            planDay.setStart((late || latestPassed ? betterSet : NIGHT_FIX)!);
            setConfirm(null);
          }}
          onKeep={() => setConfirm(null)}
        />
      )}

      {/* F9: interactive planner chrome stays out of Google's snippets (data-nosnippet). */}
      {/* Buttons and links here are pointer targets (Tailwind 4 leaves buttons on the arrow); a washed-out one keeps its own cursor. */}
      <section id={PLAN_CARD_ID} data-nosnippet aria-label={t("Váš plán")} className={`${part} scroll-mt-[calc(64px+env(safe-area-inset-top))] lg:scroll-mt-3 [&_a]:cursor-pointer [&_button:not(:disabled):not([aria-disabled])]:cursor-pointer`}>
        <h2 className="text-[1.35rem] leading-tight font-bold">{t("Váš plán")}</h2>
        {/* Quiet once there is a start (Peter, 2026-11-11); without one a card asks for it (2026-11-12). Not a step of its
            own: tried 29 Nov 2026, Peter disliked it. */}
        <div data-plan-start className="flex flex-col">
          <PlanStartAsk />
        </div>

        <PlanDayProvider value={planDay}>
        <PlanStepsProvider steps={steps} resultId="vas-den" name={trip.name}>

        {routeChoice ? (
          routesStep
        ) : (
          // The kids' switch changes this walk time, so it sits here and not in Kedy (Peter, 2026-11-12).
          <StepInfo
            title={t("Kadiaľ pôjdete")}
            extra={
              <div className="flex flex-col gap-2.5">
                <KidsRow boxed />
                <NoStartNote>{t("Časy trás platia od parkoviska, cestu k nemu bez štartu nepočítame.")}</NoStartNote>
              </div>
            }
          >
            <span className="font-data">{formatDuration(walkMinutes(onFoot, withKids))}</span> · <span className="font-data">{formatKm(onFoot.m, lang)}</span> · <span className="font-data">+{onFoot.ascentM} m</span>
            {withKids ? ` · ${t("s deťmi")}` : ""}
          </StepInfo>
        )}

        {!custom && (
        <>
        <PlanStep id="access" n={accessN} title={t("Ako pôjdete")} icon={walking ? "walker" : transit ? "bus" : "car"} summary={accessSummary}>
          <NoStartNote>{t("Bez štartu nepočítame cestu autom ani autobusom.")}</NoStartNote>
          {/* The choices of the step together in one card, the extras under it (Peter, 23 Dec 2026). */}
          <div data-step-card className={STEP_CARD}>
          <TravelSwitch roadMin={roadMin} busTotal={stopTotals[stopChoice] ?? null} busPending={stopsPending} noCar={noCar} noBus={noBus} walkMin={walkThere} walking={walking} onWalk={setOnFoot} />
          {/* The sub-heading follows the choice (Peter, 2026-11-13, mockup D1): where to park, or where to get off; on foot there is none. */}
          {!walking && (
            <h3 className="flex items-center gap-2 text-base font-bold">
              {transit ? (
                <>
                  <span className="text-[var(--accent)]">
                    <UiIcon name="bus" size={20} />
                  </span>
                  {t("Kde vystúpite")}
                </>
              ) : (
                <>
                  <span aria-hidden="true" className="grid h-[18px] w-[18px] place-items-center rounded bg-[var(--accent)] text-[12px] leading-none font-extrabold text-[var(--accent-contrast)]">
                    P
                  </span>
                  {t("Kde zaparkujete")}
                </>
              )}
            </h3>
          )}
          {transit ? <StopOptions /> : <ParkingOptions />}
          </div>
          {accessMap}
          {transit && <TransitHandoff plan={plan} />}
        </PlanStep>

        <PlanStep
          id="places"
          n={placesN}
          title={t("Zastávky a prestávky")}
          icon="cup"
          // The stops alone push the walk past sunset: the step's own box (PoiList, R1w) says why and how out.
          warn={ready && stopsAdvice(plan, stops.map((s) => ({ id: s.id, name: s.name, minutes: s.min }))) !== null}
          summary={
            <>
              {goalKind && (
                <>
                  {t("V cieli")} <span className="font-data">{formatDurationShort(stayMin)}</span> ·{" "}
                </>
              )}
              {stops.length === 0 ? (
                hasPlaces ? t("Zatiaľ žiadna nevybraná") : t("Prestávka na obed? Pridajte ju nižšie")
              ) : (
                <>
                  {stopsWord} · <span className="font-data">+{formatDurationShort(stopMin)}</span>
                </>
              )}
            </>
          }
        >
          <NoStartNote>{t("Návrat počítame bez cesty autom.")}</NoStartNote>
          {/* The places to stop at come first (Peter, 18 Dec 2026: the list was hidden below), then the lunch break and the
              time at the goal. */}
          {placesMap}
          {/* The choices together in one card (Peter, 23 Dec 2026): the places, the lunch break, the time at the goal. */}
          <div data-step-card className={STEP_CARD}>
            <div data-places-list className="flex flex-col">
              {places}
            </div>
            <div data-lunch className={`flex flex-col ${hasPlaces ? "border-t border-[var(--border)] pt-3" : ""}`}>
              <StopsRow slug={trip.slug} hasPlaces={hasPlaces} loop={!!walkProfile?.loop} lunch={lunch} />
            </div>
            {goalKind && stayDefault && (
              <div data-stay className="flex flex-col border-t border-[var(--border)] pt-3">
                <GoalStayRow min={stayMin} changed={goalStay.changed} fallback={stayDefault} kind={goalKind} onSet={goalStay.set} onReset={goalStay.reset} />
              </div>
            )}
          </div>
        </PlanStep>
        </>
        )}

        <PlanStep id="when" n={whenN} title={t("Kedy")} icon="cal" warn={kedy.warn} summary={kedy.summary}>
          <NoStartNote>{t("Bez štartu nevieme, kedy vyraziť ani kedy budete doma.")}</NoStartNote>
          <KedyBody {...kedyProps} />
        </PlanStep>

        <div id="vas-den" className="flex scroll-mt-[calc(64px+env(safe-area-inset-top))] flex-col gap-4 lg:scroll-mt-3">
        {plan && <DayFacts plan={plan} dayLine={dayLine} warn={kedy.warn} facts={dayFacts} />}
        {plan && (
          <section aria-label={t("Priebeh dňa")} className="flex flex-col gap-4 border-t border-[var(--border)] pt-4">
            {(dayMap || sun) && (
              // The map and the sun dial are one block (Peter, 2026-11-13: a legend between them made the map feel
              // disconnected), with one legend under it for both.
              <div data-day-card className="flex flex-col gap-2">
                {/* Framed inside the card: the dial's sky would otherwise blend into the page. */}
                <div className="overflow-hidden rounded-xl border border-[var(--border)]">
                  {dayMap}
                  {sun && <SunArc key={date ?? ""} plan={plan} profile={profile} sun={sun} hasDrive={hasDrive} byBus={transit} byTrain={byTrain} weather={weather.below} legend={false} />}
                  <DayTicks plan={plan} goal={profile ? goalTime(plan, profile) : null} goalWord={profile ? t(GOAL_WORDS[profile.goalKind].noun) : null} />
                </div>
                <DayMapLegend
                  colours={dayMap && profile ? trailColours(profile, plan.hikeStart.getTime(), plan.hikeEnd.getTime(), plan.sunset.getTime()) : []}
                  mode={walking ? "foot" : transit ? (byTrain ? "train" : "bus") : "car"}
                  stopKinds={dayMap ? [...new Set(stops.flatMap((s) => (s.id === LUNCH.id ? ["obcerstvenie" as const] : walkProfile?.places?.find((p) => p.id === s.id)?.kind ?? [])))] : []}
                  map={!!dayMap}
                  sun={!!sun}
                  hasDrive={hasDrive}
                  late={plan.hikeEnd > plan.sunset}
                />
              </div>
            )}
            {plan.startsInDark && (
              <p className="flex items-start gap-1.5 text-sm text-[var(--warn)]">
                <UiIcon name="warn" size={16} className="mt-0.5" />
                <span>{t("Túra začína pred východom slnka, vezmite si čelovku.")}</span>
              </p>
            )}
            {/* Peter: the arrival is the first big time; the departure (also set in the box above) sits
                small over it, a chip centred over the row (Peter 2026-11-14: not stuck in the left corner). */}
            {hasDrive && (
              <p data-day-times className="font-data -mb-2.5 w-fit self-center rounded-full bg-[var(--segment-bg)] px-2.5 py-0.5 text-[14px] leading-tight font-semibold">
                {t("odchod z domu")} {formatTime(plan.segments[0].start)}
              </p>
            )}
            <ol data-day-times className="font-data grid grid-cols-[repeat(4,auto)] justify-between gap-x-2 text-[1.3rem] leading-tight font-bold sm:text-[1.6rem]">
              <Step
                label={t(transit && stop ? "zastávka" : hasDrive ? (parking ? "parkovisko" : "na mieste") : "túra")}
                time={plan.hikeStart}
              />
              {profile && <Step label={t(GOAL_WORDS[profile.goalKind].noun)} time={goalTime(plan, profile)} approx />}
              {/* One line each on a phone (Peter): "späť na zastávke" wrapped. */}
              <Step label={t(transit && stop ? "na zastávke" : hasDrive ? "pri aute" : "späť")} time={plan.hikeEnd} />
              {plan.segments[plan.segments.length - 1].kind === "drive-back" && <Step label={t("doma")} time={plan.segments[plan.segments.length - 1].end} />}
            </ol>
            {/* The TANAP daylight rule is one of the recap's rows (same condition and words), so its separate box
                here is gone: it showed the same text twice in a row. */}
            <PlanWarningsRecap warnings={warnings} />
            {transit && <TransitLegs plan={plan} />}
            {driveApprox && !transit && (
              <p className="text-xs text-[var(--muted)]">{t("Cestu autom teraz odhadujeme podľa vzdialenosti (~{t}).", { t: formatDuration(driveMin!) })}</p>
            )}
            {!start && !transit && <p className="text-xs text-[var(--muted)]">{t("Vyberte, odkiaľ vyrážate, a pridáme aj cestu autom.")}</p>}
          </section>
        )}

        {introRow}
        {/* Saving sits at the end of the day card (Peter's pick, 26 Nov 2026), also with no plan yet. */}
        <div data-nosnippet data-save-wrap className="border-t border-[var(--border)] pt-4 [&_a]:cursor-pointer [&_button:not(:disabled):not([aria-disabled])]:cursor-pointer">
          <SaveTripButton sun={sun} tripPlan={tripPlan} closures={dayClosures} saving={saving} where={calendarPlace} share={trip} />
        </div>
        {/* The visited row, the card's last row (Peter, 27 Nov 2026: in the same card as Save, not a card of its own). */}
        {visit}
        </div>
        </PlanStepsProvider>
        </PlanDayProvider>
      </section>

      {/* Its own card (Peter, 2026-11-11): navigate, share and the GPX are what you do with a finished plan. Named "Na cestu" since 29 Nov 2026 (share moved next to Save, C247; "Navigácia a zdieľanie" from 26 Nov 2026 (was "Uložiť a navigovať"; saving moved into the day card above). */}
      <section data-nosnippet data-plan-extra aria-label={t("Na cestu")} className={`${part} [&_a]:cursor-pointer [&_button:not(:disabled):not([aria-disabled])]:cursor-pointer`}>
        <h2 className="text-[1.35rem] leading-tight font-bold">{t("Na cestu")}</h2>
        <TripHandoff nav={<NavHandoff slug={trip.slug} drive={destination} start={start} walkFrom={walkStart} walk={walk} join={trailJoin} />} gpx={gpxAction} />
      </section>
      <AppPromo />

      {/* The "no closure data" box stands alone between the cards, not as a row among the trail's facts. */}
      {children}

      <section data-plan-outro aria-label={t("Dobré vedieť pred výletom")} className={part}>
        <h2 className="px-1 text-base font-semibold text-[var(--foreground)]">{t("Dobré vedieť pred výletom")}</h2>

        {outro}
        <p className="text-xs text-[var(--muted)]">
          {t("Čo si overiť pred odchodom a kto platí záchranu:")}{" "}
          <LangLink href="/upozornenie" className="underline">
            {t("Upozornenie")}
          </LangLink>
        </p>
      </section>
    </div>
  );
}

/** Leaving before this hour is not a usual day out: asked about once (a mistyped "01:00" for "10:00"). */
const UNUSUAL_BEFORE_HOUR = 4;
/** What a night-time departure is changed to. */
const NIGHT_FIX = "08:00";

/** "Naozaj o 16:30?": change to the latest good start, or keep the odd time. */
/** "09:40" as the rest of the plan writes it: "9:40". Display only. */
const shortTime = (hhmm: string) => hhmm.replace(/^0/, "");

function UnusualTime({ time, text, better, onBetter, onKeep }: { time: string; text: string; better: string | null; onBetter: () => void; onKeep: () => void }) {
  const t = useT();
  // A choice fades the dialog out first, then applies it (Peter, 17 Nov).
  const { state, leave } = useLeave();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && leave(onKeep);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave, onKeep]);
  return (
    // In the middle of the screen, also on phones (Peter: a bottom sheet looked too unimportant).
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4" role="alertdialog" aria-modal="true" aria-labelledby="unusual-time">
      <div data-state={state} className="pres pres-backdrop absolute inset-0 bg-black/50" onClick={() => leave(onKeep)} />
      <div data-state={state} className="pres pres-pop relative flex w-full max-w-[420px] flex-col gap-3 rounded-[20px] border-2 border-[var(--warn)] bg-[var(--card-bg)] p-5 shadow-[var(--shadow-float)]">
        <h2 id="unusual-time" className="flex items-center gap-2 text-lg font-bold">
          <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-[var(--warn)]" aria-hidden="true">
            <path d="M12 3 22 20H2z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M12 9.5v4.5M12 16.8v.4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <span>
            {t("Naozaj o")} <span className="font-data">{shortTime(time)}</span>?
          </span>
        </h2>
        <p className="text-[15px]">{text}</p>
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          {better && (
            <button
              type="button"
              onClick={() => leave(onBetter)}
              autoFocus
              className="rounded-xl bg-[var(--accent)] px-4 py-3 text-[15px] font-bold text-[var(--accent-contrast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              {t("Zmeniť na")} <span className="font-data">{shortTime(better)}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => leave(onKeep)}
            autoFocus={!better}
            className="rounded-xl border border-[var(--border)] px-4 py-3 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            {t("Ponechať")} <span className="font-data">{shortTime(time)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** One warning, in the words the trip page uses for each case. */
function lateText(
  verdict: Verdict,
  o: { latestPassed: boolean; tooLong: boolean; startWord: string; latest: string },
  lang: Lang
): string {
  const t = (sk: string, vars?: Record<string, string>) => tr(lang, sk, vars);
  if (o.tooLong) return t("Na tento deň je túra pridlhá, za svetla ju nestihnete. Skúste deň s dlhším svetlom alebo kratšiu trasu.");
  if (o.latestPassed) return t("Na dnes je to už neskoro, späť by ste boli po tme. Skúste zajtra ráno.");
  const leave = t("{start} najneskôr o {time}.", { start: o.startWord, time: o.latest });
  if (verdict === "tight") return t("Stihnete to tesne pred západom slnka. Pre rezervu {start} najneskôr o {time}.", { start: `${o.startWord.charAt(0).toLowerCase()}${o.startWord.slice(1)}`, time: o.latest });
  if (verdict === "after-dusk") return `${t("Späť by ste boli až po tme.")} ${leave}`;
  return `${t("Späť by ste boli po západe slnka.")} ${leave}`;
}

function Step({ label, time, approx = false }: { label: string; time: Date; approx?: boolean }) {
  return (
    // Bottom-aligned: labels of any length keep the times on one line.
    <li className="flex flex-col justify-end">
      <span className="block font-sans text-[13px] leading-tight font-medium whitespace-nowrap text-[var(--muted)]">{label}</span>
      <span>
        {approx ? "~" : ""}
        {formatTime(time)}
      </span>
    </li>
  );
}

