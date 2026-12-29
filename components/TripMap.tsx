"use client";

import { cutAlong } from "@/lib/routeOverlap";
import { customColourAt } from "@/lib/customSaved";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { BBox, LatLng, TrailDetail } from "@/lib/types";
import { haversineM, legOffPath, nearestOnPath } from "@/lib/geo";
import { useDriveRoute, useWalkRoute, useWalkRoutes } from "@/lib/useDriveRoute";
import { useUserLocation } from "@/lib/userLocation";
import { useHomeStop } from "@/lib/useHomeStop";
import { fetchGpxText, fetchTrack, parseGpxTrackExact } from "@/lib/gpx";
import { GOAL_LABEL, TRANSIT_LABEL, formatWalk } from "@/lib/format";
import { poiIcon, poiLabel } from "@/lib/food";
import { kindSvg } from "@/lib/kindIcons";
import { GOAL_COLOUR, POI_COLOUR } from "@/lib/palette";
import { MARKING_COLOR, MARKING_LABEL, trackColor } from "@/lib/mapLayers";
import { markingAt, markingRuns } from "@/lib/markSigns";
import type { MarkSigns } from "@/lib/markSigns";
import { linesNear, markingAlong } from "@/lib/sideMarking";
import type { MarkColour } from "@/lib/tripSchema";
import { TrailMap } from "@/components/TrailMapClient";
import type { MapMarker, MapTrack, SideLeg } from "@/components/TrailMap";
import { useTripAccess } from "@/components/TripAccess";
import { stopFor, useTripStops } from "@/lib/tripStops";
import { focusOnMap, onMapFit } from "@/lib/mapFocus";
import type { MapFit } from "@/lib/mapFocus";
import { justPickedRoute, markRoutePicked } from "@/lib/planUi";
import { setHoveredRoute, useHoveredRoute, usePlanInfo, useRouteStepOpen } from "@/lib/routeHover";
import { NETWORK_ON } from "@/lib/trailNetwork";
import { useLang, useT } from "@/lib/i18n";
import { langPath } from "@/lib/lang";
import { swapRoute } from "@/components/CameFrom";
import { keptMapKey } from "@/lib/keptMap";
import { UNMARKED_COLOUR, useDayModel } from "@/lib/dayClock";
import { attachDayWalker } from "@/lib/dayWalker";
import { formatTime } from "@/lib/format";
import { thinPois } from "@/lib/mapThin";

/** From this zoom in, every place on the map shows (no "+N" pins). */
const NEAR_ZOOM = 15;

/** Another route to the same place: drawn faint, a tap opens it. */
export interface OtherRoute {
  slug: string;
  label: string;
  points: [number, number][];
  /** Its colour in the route list (the dot by its name), shown when it is hovered. */
  colour: string;
  /** Drawn only while hovered: loops run along routes already drawn. */
  hoverOnly?: boolean;
}

interface Props {
  detail: TrailDetail;
  gpxUrl: string | null;
  /** The line itself as [lat, lon], in place of the GPX file (a loop of two routes has no file). */
  path?: [number, number][];
  others?: OtherRoute[];
  /** A loop passes each place once; a there-and-back walk twice (stops pick the way there, back or both). */
  loop?: boolean;
  /** Where the walk changes trail marking (lib/markSigns.ts). */
  marks?: MarkSigns;
  /** The picked route's colour from the route list; else its trail marking's. */
  colour?: string;
  /**
   * What the map first frames: all the routes, the parking (or stops) on offer, or the places on the way.
   * Without it this is the big map beside the page, which frames the trail and follows the plan steps (lib/mapFocus.ts).
   */
  focus?: MapFit;
  /** One place's routes share it: the map is kept alive across the soft navigation between their pages (lib/keptMap.ts). */
  placeKey?: string;
  /** Every route in its list colour, not only the picked one (the trip page's own map on phones, Peter 18 Dec 2026). */
  allColours?: boolean;
}

/** How many parking lots or stops the plan offers (ParkingBlock, TransitBlock). */
const OFFERED = 4;

/** Other routes in a muted slate: clearly not the walk you picked (that one keeps its trail colour), still easy to see. */
const OTHER_ROUTE_COLOUR = "#6b7a93";
/** The KST sign on a marking pin (.mt-pin-mark, 14 px inside its edge): white, the colour, white, each band on whole pixels so it stays crisp on a screen with one pixel per point. "gradient" in it is what the pin's CSS looks for. */
// In shares of the sign's height, so a smaller sign still shows white-colour-white (fixed pixels lost the bottom stripe).
const markStripe = (colour: string) => `linear-gradient(#fff 0 29%, ${colour} 29% 71%, #fff 71%)`;

/** Closer than this, the car is at the trail: no walking link. */
const AT_TRAIL_M = 60;
/** A stored walk ending this close to the join point is the one to draw (pipeline/walks.py). */
const STORED_END_M = 40;
/** A marking sign this close to the drawn walk is on it (the GPX line and the trip's path differ by a few metres). */
const SIGN_ON_TRACK_M = 40;
/** A place on the way this close to the goal is the goal itself: one pin, not two. */
const SAME_PLACE_M = 60;

const WAY_WORDS = { tam: "cestou tam", spat: "cestou späť", oboje: "cestou tam aj späť" } as const;

const pair = (p: LatLng): [number, number] => [p.lat, p.lon];

/**
 * The trip sheet's map: one track plus every pin that belongs to the trip.
 * With a start, the whole way: the drive (dashed) to the chosen parking, the
 * walk from there to the trail (dotted), then the trail itself.
 */
export function TripMap({ detail, gpxUrl, path, others: othersProp = [], loop: ownLoop = false, marks: ownMarks, colour: routeColour, focus: focusProp, placeKey, allColours = false }: Props) {
  const t = useT();
  // The day map (under Priebeh dňa) is about your day: your route, the ride's end, your stops, the goal and the walker. Not the other routes or the drive.
  const day = focusProp === "day";
  // The route step's map shows every option at once (quiet grey), a tap on one picks it, as its row in the list does.
  const routesMap = focusProp === "routes";
  const accessMap = focusProp === "access";
  const dayModel = useDayModel();
  const lang = useLang();
  const { trail, trailheads, pois } = detail;
  const router = useRouter();
  const { parkingLots, choice, choose, rideTo: destination, trailJoin, trailExit, trailStart, walkFrom, walkLine, transit, stops, stopChoice, chooseStop, skip, walking, custom, customIndex } = useTripAccess();
  const [gpxPoints, setGpxPoints] = useState<[number, number][]>([]);
  // A custom route picked for the plan draws its own line, purple as on its page, without the trip's signs.
  const customPoints = useMemo(() => custom?.line?.map(([lon, lat]) => [lat, lon] as [number, number]) ?? null, [custom]);
  const points = customPoints ?? path ?? gpxPoints;
  const loop = custom ? custom.closed : ownLoop;
  const marks = custom ? undefined : ownMarks;
  const ownColour = custom ? customColourAt(customIndex) : routeColour;
  const { start } = useUserLocation();
  // The big map takes its frame from the plan step the visitor opens; a step's own map keeps the one it was given.
  const [asked, setAsked] = useState<{ focus: MapFit; n: number } | null>(null);
  useEffect(() => (focusProp ? undefined : onMapFit((focus) => setAsked((a) => ({ focus, n: (a?.n ?? 0) + 1 })))), [focusProp]);
  const focus = focusProp ?? asked?.focus ?? null;
  // Parking and stops show on the access (step 3), day and big maps, not on the route and stops step maps.
  const showAccess = focusProp !== "routes" && focusProp !== "places";
  // Places the group added as stops: their pins stand out and the popup offers to remove them.
  const { stops: addedStops, toggle: toggleStop } = useTripStops(trail.slug);
  const homeStop = useHomeStop(transit ? start : null);
  // By bus or train the line runs along the roads to the stop: roughly the bus's way, no timetable yet.
  const drive = useDriveRoute(start, destination);

  // Where the walk to the trail begins: the stop, the chosen parking, else the end of the road route.
  // It ends where it meets the trail: the start, or the nearest point when parked up the trail.
  const driveEnd = drive.route?.points[drive.route.points.length - 1];
  // Pešo: the walk runs from the start itself.
  const carStop: LatLng | null = walking ? start : (walkFrom ?? (!transit && driveEnd ? { lat: driveEnd[0], lon: driveEnd[1] } : null));
  const needsWalk = carStop !== null && trailJoin !== null && haversineM(carStop, trailJoin) > AT_TRAIL_M;
  // The weekly build stores this walk on paths; use it when it ends where the page joins the trail.
  const storedEnd = walkLine?.line[walkLine.line.length - 1];
  const stored =
    needsWalk && storedEnd && haversineM({ lat: storedEnd[1], lon: storedEnd[0] }, trailJoin!) <= STORED_END_M ? walkLine : null;
  const walk = useWalkRoute(needsWalk && !stored ? carStop : null, needsWalk && !stored ? trailJoin : null);
  const walkLeg = useMemo<[number, number][] | undefined>(() => {
    if (!needsWalk) return undefined;
    // No footpath route (offline, router down): a straight dotted line still shows where to go.
    const pts = stored?.line.map(([lon, lat]) => [lat, lon] as [number, number]) ?? walk.route?.points ?? [pair(carStop!), pair(trailJoin!)];
    return [pair(carStop!), ...pts, pair(trailJoin!)];
  }, [needsWalk, stored, walk.route, carStop?.lat, carStop?.lon, trailJoin]); // eslint-disable-line react-hooks/exhaustive-deps
  // A loop joined from a car park can be left nearer the car (lib/trailJoin.ts `exit`): that walk back is drawn too.
  const needsExit = !walking && !transit && carStop !== null && trailExit !== null && haversineM(carStop, trailExit) > AT_TRAIL_M;
  const exitWalk = useWalkRoute(needsExit ? trailExit : null, needsExit ? carStop : null);
  const exitLeg = useMemo<[number, number][] | undefined>(() => {
    if (!needsExit) return undefined;
    const pts = exitWalk.route?.points ?? [];
    return [pair(trailExit!), ...pts, pair(carStop!)];
  }, [needsExit, exitWalk.route, carStop?.lat, carStop?.lon, trailExit]); // eslint-disable-line react-hooks/exhaustive-deps

  // The road route ends on the nearest road; finish the line at the parking itself.
  const driveLeg = useMemo<[number, number][] | undefined>(() => {
    const pts = drive.route?.points;
    if (!pts?.length || !destination) return pts;
    return [...pts, pair(destination)];
  }, [drive.route, destination]);

  useEffect(() => {
    let cancelled = false;
    if (gpxUrl && !path) {
      fetchTrack(gpxUrl).then((track) => {
        if (!cancelled) setGpxPoints(track.map((p) => [p.lat, p.lon]));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [gpxUrl, path]);

  // Fewer pins: the best known few of each kind off the walk, the rest of that kind as one "+N" pin until it is
  // tapped open (Peter, 16 Dec 2026: ~30 restaurants round Trenčiansky hrad cluttered the map, even on a computer).
  const [openKinds, setOpenKinds] = useState<ReadonlySet<string>>(() => new Set());
  // Zoomed in close, every place shows; zoomed back out, the "+N" pins fold them again, your own stops stay
  // (Peter, 18 Dec 2026). "Ukázať všetky" opens a kind until the map is zoomed out again.
  const [near, setNear] = useState(false);
  const zoomWatch = useCallback((_ml: unknown, map: { getZoom: () => number; on: (e: "zoom", f: () => void) => unknown; off: (e: "zoom", f: () => void) => unknown }) => {
    const f = () => {
      const z = map.getZoom();
      setNear(z >= NEAR_ZOOM);
      if (z < NEAR_ZOOM - 0.75) setOpenKinds((o) => (o.size ? new Set() : o));
    };
    map.on("zoom", f);
    f();
    return () => void map.off("zoom", f);
  }, []);
  const thinned = useMemo(
    () => thinPois(pois, new Set(addedStops.map((s) => s.id)), near ? new Set(pois.map((p) => p.kind)) : openKinds),
    [pois, addedStops, openKinds, near]
  );

  // Side trips to the stops the group added: from where they leave the trail, along the paths.
  const sideStops = useMemo(
    () =>
      pois.flatMap((poi) => {
        const stop = addedStops.find((s) => s.id === poi.id);
        return poi.detour_min !== null && stop ? [{ poi }] : [];
      }),
    [pois, addedStops]
  );
  // A place nearer the walk from the car (or the stop) than the trail leaves from that walk (Peter
  // 2026-10-23: a buffet by the car park was reached via the trail start and back).
  const sideFrom = useMemo(() => {
    if (points.length < 2) return [];
    const ll = points.map(([lat, lon]) => ({ lat, lon }));
    const walk = walkLeg?.map(([lat, lon]) => ({ lat, lon })) ?? [];
    return sideStops.map(({ poi }) => {
      const onTrail = nearestOnPath(ll, poi.location);
      const onWalk = walk.length >= 2 ? nearestOnPath(walk, poi.location) : null;
      return onWalk && (!onTrail || onWalk.distanceM < onTrail.distanceM)
        ? { from: onWalk.point, offTrail: true }
        : { from: onTrail?.point ?? ll[0], offTrail: false };
    });
  }, [points, walkLeg, sideStops]);
  const sidePairs = useMemo<[LatLng, LatLng][]>(
    () => sideFrom.map(({ from }, k) => [from, sideStops[k].poi.location] as [LatLng, LatLng]),
    [sideFrom, sideStops]
  );
  const sideRoutes = useWalkRoutes(sidePairs);
  // Each in its place's own colour, so the way to a stop stands out from the trail and the walk from the car.
  // The walk router starts at the nearest point of the trail, but the path to the place often leaves
  // the trail a bit further on: the first stretch then runs along the trail (Peter, 2026-10-29: "you
  // would have to come back"). The leg is drawn from where it really leaves the trail or the walk.
  const sideLegs = useMemo<SideLeg[]>(() => {
    const ll = points.map(([lat, lon]) => ({ lat, lon }));
    const walk = walkLeg?.map(([lat, lon]) => ({ lat, lon })) ?? [];
    return sidePairs.map(([from, to], i) => {
      return {
        id: sideStops[i].poi.id,
        points: legOffPath(sideFrom[i].offTrail ? walk : ll, pair(from), sideRoutes[i]?.points ?? [], pair(to)),
        colour: POI_COLOUR[sideStops[i].poi.kind],
      };
    });
  }, [points, walkLeg, sidePairs, sideRoutes, sideStops, sideFrom]);

  // Parked up the trail: the stretch below the join is drawn faint, the walk you do in full colour.
  // There-and-back tracks run out and back, so that stretch is cut at both ends.
  // Another route lights up under the pointer only while you're choosing the route: step 1's map, or the big map
  // framing step 1 (or not asked for any step yet). In steps 2-4 and the day map the other routes stay grey
  // (Peter, 17 Nov, C186: "I don't want a different route showing up when I'm just looking at the one I want to go on").
  // Shutting step 1 by its header asks the map for nothing new, so whether it is open is read too (Peter, 18 Nov).
  const routeStepOpen = useRouteStepOpen();
  // The big map beside a computer's trip page (no focus of its own): every route in its colour while the trip's own
  // page shows, like the phone's first map, since the colours are listed under it.
  const planInfo = usePlanInfo();
  const colourAll = allColours || (!focusProp && planInfo !== false);
  const introCard = !focusProp && !allColours && planInfo === true;
  const routeHover = !day && (routesMap || (!focusProp && routeStepOpen !== false && (!asked || asked.focus === "routes")));
  // The other routes of the place show on the trip's own page and while choosing the route only. In the later steps
  // and the day map the plan is on one route, so the others are neither drawn nor tappable: a tap there left the plan
  // for the other route's intro page (Peter, 29 Dec 2026; replaces the grey lines of C186).
  const showOthers = routesMap || (!focusProp && (planInfo !== false || (routeStepOpen !== false && (!asked || asked.focus === "routes"))));
  const others = useMemo(() => (showOthers ? othersProp : []), [showOthers, othersProp]);
  const hoveredAny = useHoveredRoute();
  const hovered = routeHover ? hoveredAny : null;
  // Leaving step 1 with the pointer on a route: drop it, so it isn't still lit when step 1 comes back.
  const hadRouteHover = useRef(routeHover);
  useEffect(() => {
    if (hadRouteHover.current && !routeHover) setHoveredRoute(null);
    hadRouteHover.current = routeHover;
  }, [routeHover]);
  // The other routes' full tracks from the place's GPX (the picked route's file holds them all):
  // the trip file's lines are simplified and looked "low-poly" next to the picked one (Peter, 2026-10-27).
  const otherSlugs = others.map((o) => o.slug).join(",");
  const [fullOthers, setFullOthers] = useState<Record<string, [number, number][]>>({});
  useEffect(() => {
    let cancelled = false;
    if (gpxUrl && otherSlugs) {
      fetchGpxText(gpxUrl.split("#")[0]).then((text) => {
        if (cancelled || !text) return;
        const got: Record<string, [number, number][]> = {};
        for (const slug of otherSlugs.split(",")) {
          const track = parseGpxTrackExact(text, slug);
          if (track.length >= 2) got[slug] = track.map((p) => [p.lat, p.lon]);
        }
        setFullOthers(got);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [gpxUrl, otherSlugs]);
  const otherTracks = useMemo<MapTrack[]>(
    () =>
      // An other route under the pointer (on the map or in the route list) lights up in its list colour.
      // While choosing the route every other one is drawn thin in its list colour, not grey, so you can see which goes
      // where and which one is picked (Peter, 29 Dec 2026).
      others.flatMap((o): MapTrack[] => {
        const pts = fullOthers[o.slug] ?? o.points;
        return o.slug === hovered
          ? [{ slug: o.slug, label: o.label, points: pts, color: o.colour, state: "selected" }]
          : o.hoverOnly && !routesMap
            ? []
            : // Where it runs along the picked route it is left out, so the picked one keeps its colour there
              // (Peter, 29 Dec 2026: a green route over the blue one made that stretch look green).
              cutAlong(pts, points).map((run) => ({ slug: o.slug, label: o.label, points: run, color: colourAll || routeHover ? o.colour : OTHER_ROUTE_COLOUR, state: "normal" as const }));
      }),
    [others, hovered, fullOthers, routesMap, colourAll, routeHover, points]
  );
  // Each marking sign sits on the drawn line: the trip's path and the GPX line differ by a few
  // metres, and a sign off the line looked lost (Peter, 2026-10-29). Found in walking order; a sign
  // with no line near it is left out.
  const signs = useMemo(() => {
    if (!marks || points.length < 2) return [];
    const up = loop ? points.length - 1 : Math.floor((points.length - 1) / 2);
    const ll = points.slice(0, up + 1).map(([lat, lon]) => ({ lat, lon }));
    let at = 0;
    const out: (MarkSigns["signs"][number] & { at: number; f: number })[] = [];
    for (const s of marks.signs) {
      const hit = nearestOnPath(ll.slice(at), s.location);
      if (!hit || hit.distanceM > SIGN_ON_TRACK_M) continue;
      at += hit.i;
      out.push({ ...s, location: hit.point, at, f: hit.t });
    }
    return out;
  }, [points, marks, loop]);

  // The marking each side walk follows: a sign where it leaves the trail.
  const sideKey = JSON.stringify(sideLegs.map((l) => l.points));
  const [sideMarks, setSideMarks] = useState<{ key: string; marks: (MarkColour | null | undefined)[] }>({ key: "", marks: [] });
  useEffect(() => {
    let cancelled = false;
    const legs = JSON.parse(sideKey) as [number, number][][];
    const trip = points.map(([lat, lon]) => ({ lat, lon }));
    // The route's own marking where the walk turns off: on a line carrying several markings, the
    // other one is the one to name, or both signs at the junction would say the same (Peter, 2026-10-29).
    const up = loop ? points.length - 1 : Math.floor((points.length - 1) / 2);
    const routeAt = (p: [number, number]): MarkColour | null => {
      const hit = nearestOnPath(trip, { lat: p[0], lon: p[1] });
      if (!marks || !hit) return null;
      const at = hit.i + hit.t;
      return markingAt(signs, marks.start, loop || at <= up ? at : points.length - 1 - at);
    };
    Promise.all(legs.map(async (leg) => markingAlong(leg.slice(0, -1), await linesNear(leg), trip, routeAt(leg[0])))).then(
      (marks) => !cancelled && setSideMarks({ key: sideKey, marks })
    );
    return () => {
      cancelled = true;
    };
  }, [sideKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Parked up the trail (`skip`): where the walk joins the trail on the way out and back. The stretches before and
  // after are skipped and drawn faint. Segment indices: the cut on the way out lies in segment `outI`, on the way back in `backI`.
  const cut = useMemo(() => {
    if (!skip || !trailJoin || points.length < 3) return null;
    const ll = points.map(([lat, lon]) => ({ lat, lon }));
    if (loop) {
      // A loop is walked from where you get on, round past its start, to where you get off (Peter 17 Dec 2026, Posed:
      // halving it like a there-and-back drew the wrong stretch). `backI` before `outI`: the walk wraps past the start.
      if (!trailExit) return null;
      const on = nearestOnPath(ll, trailJoin);
      const off = nearestOnPath(ll, trailExit);
      if (!on || !off) return null;
      return {
        outI: on.i,
        backI: off.i,
        outT: on.t,
        backT: off.t,
        a: [on.point.lat, on.point.lon] as [number, number],
        b: [off.point.lat, off.point.lon] as [number, number],
      };
    }
    const mid = Math.floor((points.length - 1) / 2);
    const out = nearestOnPath(ll.slice(0, mid + 1), trailJoin);
    const back = nearestOnPath(ll.slice(mid), trailJoin);
    if (!out || !back) return null;
    return {
      outI: out.i,
      backI: mid + back.i,
      // How far along those two segments (0 to 1).
      outT: out.t,
      backT: back.t,
      a: [out.point.lat, out.point.lon] as [number, number],
      b: [back.point.lat, back.point.lon] as [number, number],
    };
  }, [skip, trailJoin, trailExit, points, loop]);

  const tracks = useMemo<MapTrack[]>(() => {
    const color = ownColour ?? trackColor(trail.marking);
    // Drawn where they really run, never shifted aside: a shifted line bent and broke at sharp
    // turns (Peter, 2026-10-27). Other routes run thin over the picked one (TrailMap orders
    // them), and a hovered one goes on top in its colour.
    const under = otherTracks.filter((o) => o.state !== "selected");
    const over = otherTracks.filter((o) => o.state === "selected");
    const whole: MapTrack[] = [...under, { slug: trail.slug, points, color, state: "selected", arrows: loop }, ...over];
    if (!cut) return whole;
    const { a, b, outI, backI: bi } = cut;
    if (bi + cut.backT < outI + cut.outT) {
      return [
        ...under,
        { slug: `${trail.slug}-skipped-back`, points: [b, ...points.slice(bi + 1, outI + 1), a], color, state: "dimmed" },
        { slug: trail.slug, points: [a, ...points.slice(outI + 1), ...points.slice(1, bi + 1), b], color, state: "selected", arrows: loop },
        ...over,
      ];
    }
    return [
      ...under,
      { slug: `${trail.slug}-skipped-out`, points: [...points.slice(0, outI + 1), a], color, state: "dimmed" },
      { slug: `${trail.slug}-skipped-back`, points: [b, ...points.slice(bi + 1)], color, state: "dimmed" },
      { slug: trail.slug, points: [a, ...points.slice(outI + 1, bi + 1), b], color, state: "selected", arrows: loop },
      ...over,
    ];
  }, [trail.slug, trail.marking, ownColour, points, cut, otherTracks, loop]);

  // The line in the marking colours as walked, a stretch per sign: on the day map (the sun dial's legend names them)
  // and on the step maps too, where a stretch past a grey "no marking" sign was drawn in the trail's colour
  // (Peter, 15 Nov, C168). With several routes the picked one too (Peter, 16 Nov); the others keep their list colours.
  const drawnTracks = useMemo<MapTrack[]>(() => {
    // The computer's intro card: only the routes on offer, each whole in its own list colour (Peter, 23 Dec 2026).
    // The phone's intro page too: just the routes, each in its list colour, no marking colours or arrows
    // (Peter, 29 Dec 2026: the sign colours on the picked one were confusing there).
    if (introCard || allColours) return tracks.map((tk) => (tk.state === "dimmed" ? tk : { ...tk, state: "selected" as const, arrows: false }));
    if (!marks || points.length < 3) return tracks;
    // Cut exactly at the signs (lib/markSigns.ts). Parked up the trail: the skipped stretches keep their marking
    // colours too, only faint (Peter, 17 Nov: with the nearer parking the whole line came out in the route's own colour).
    const runs: MapTrack[] = markingRuns(points, signs, marks.start, loop, cut && { from: cut.outI + cut.outT, to: cut.backI + cut.backT, a: cut.a, b: cut.b }).map((r, k) => ({
      slug: `${trail.slug}-m${k}`,
      points: r.points,
      color: r.colour ? MARKING_COLOR[r.colour] : UNMARKED_COLOUR,
      state: r.faint ? "dimmed" : "selected",
      arrows: loop && !r.faint,
    }));
    // The step maps keep the other routes around the picked one.
    const own = (slug: string) => slug === trail.slug || slug.startsWith(`${trail.slug}-skipped-`);
    return day ? runs : tracks.flatMap((tk) => (tk.slug === trail.slug ? runs : own(tk.slug) ? [] : [tk]));
  }, [day, marks, cut, points, loop, signs, tracks, trail.slug, introCard, allColours]);

  const goal = trail.goal_location;
  const goalKind = trail.goal ?? "ine";
  // Parked up the trail, the signs on the stretch you skip go faint with it.
  const walked = useMemo(() => tracks.find((tk) => tk.slug === trail.slug)?.points ?? [], [tracks, trail.slug]);
  const markers = useMemo<MapMarker[]>(
    () => [
      // Under every other pin: a sign where the marking changes, the stripe in the colour to follow next.
      ...signs.map((s, i) => {
        const mark = (c: MarkColour | null) => (c ? t(MARKING_LABEL[c]) : t("bez značky"));
        const off = !!skip && !walked.some(([lat, lon]) => haversineM({ lat, lon }, s.location) < SIGN_ON_TRACK_M);
        return {
          id: `mark-${i}`,
          kind: "mark" as const,
          location: s.location,
          title: loop ? t("Ďalej {mark}", { mark: mark(s.colour) }) : t("Zmena značky"),
          lines: loop
            ? []
            : [t("Cestou tam ďalej {mark}", { mark: mark(s.colour) }), t("Cestou späť ďalej {mark}", { mark: mark(s.before) })],
          colour: s.colour ? markStripe(MARKING_COLOR[s.colour]) : undefined,
          dimmed: off,
        };
      }),
      // Where a side walk leaves the trail, the marking it follows to the stop.
      ...(sideMarks.key === sideKey ? sideLegs : []).flatMap((leg, i) => {
        const c = sideMarks.marks[i];
        if (c === undefined || leg.points.length < 2) return [];
        const [lat, lon] = leg.points[0];
        return [
          {
            id: `side-mark-${i}`,
            kind: "mark" as const,
            location: { lat, lon },
            title: t("K zastávke {mark}", { mark: c ? t(MARKING_LABEL[c]) : t("bez značky") }),
            lines: [t(sideStops[i].poi.name)],
            colour: c ? markStripe(MARKING_COLOR[c]) : undefined,
          },
        ];
      }),
      ...trailheads.map((th) => ({
        id: `th-${th.id}`,
        kind: "trailhead" as const,
        location: th.location,
        title: th.name,
        lines: [t("Začiatok trasy"), ...(marks ? [t("Na začiatku {mark}", { mark: marks.start ? t(MARKING_LABEL[marks.start]) : t("bez značky") })] : [])],
      })),
      // By car only parking, by train or bus only the stops: never both. Not on the step 1 and 2 maps: there they are
      // noise, they belong to step 3 (Peter, 2026-11-14).
      ...(transit || !showAccess
        ? []
        : parkingLots.map((p, i) => ({
            id: `pk-${p.id}`,
            kind: "parking" as const,
            location: p.location,
            title: t(p.name),
            lines: [
              // lib/data.ts writes the same note in Slovak (p.note); here it follows the page's language.
              `${t(p.join ? "{m} od trasy" : "{m} od začiatku trasy", { m: formatWalk(p.join?.walk_m ?? p.walk_m, lang) })}${p.fee === true ? t(", spoplatnené") : p.fee === false ? t(", bezplatné") : ""}. ${t("Zdroj: OpenStreetMap")}.`,
              ...(i === choice ? [t("Vybraté parkovisko")] : []),
            ],
            active: i === choice,
            dimmed: i !== choice,
            // Peter, 18 Dec 2026: a tap opens the car park's card, as a restaurant's (no pick, no zoom); the card's button picks it.
            action: i === choice ? undefined : { label: t("Parkovať tu"), onClick: () => choose(i) },
          }))),
      ...(transit && showAccess
        ? stops.map((s, i) => ({
            id: `ts-${s.id}`,
            kind: `transit-${s.mode}` as const,
            location: s.location,
            title: s.name,
            lines: [
              t(TRANSIT_LABEL[s.mode]),
              s.join ? t("{m} od trasy", { m: formatWalk(s.join.walk_m, lang) }) : t("{m} od začiatku trasy", { m: formatWalk(s.distance_m, lang) }),
              ...(i === stopChoice ? [t("Tu vystúpite")] : []),
            ],
            active: i === stopChoice,
            dimmed: i !== stopChoice,
            action: i === stopChoice ? undefined : { label: t("Vystúpiť tu"), onClick: () => chooseStop(i) },
          }))
        : []),
      ...(transit && homeStop
        ? [
            {
              id: "home-stop",
              kind: `transit-${homeStop.mode}` as const,
              location: homeStop.location,
              title: homeStop.name,
              lines: [t("Tu nastúpite, {m} od štartu", { m: formatWalk(homeStop.distance_m, lang) })],
            },
          ]
        : []),
      // Not on the route step's map: the stops' pins covered the routes you pick from (Peter, 9 Dec 2026, phone).
      // Nor on the Cesta step's map: there you pick where to park or get off (Peter, 18 Dec 2026: the stops got in the way).
      ...(routesMap || accessMap ? [] : thinned.folded).map((f) => {
        const first = pois.find((p) => p.id === f.ids[0])!;
        return {
          id: `more-${f.kind}`,
          kind: "poi" as const,
          location: f.location,
          title: t("Ďalšie miesta: {n}", { n: f.n }),
          lines: [t(poiLabel(first))],
          colour: POI_COLOUR[f.kind],
          icon: kindSvg(poiIcon(first), 14),
          label: `+${f.n}`,
          dimmed: true,
          action: { label: t("Ukázať všetky"), onClick: () => setOpenKinds((o) => new Set([...o, f.kind])) },
        };
      }),
      ...(routesMap || accessMap ? [] : thinned.shown).filter((p) => !goal || haversineM(p.location, goal) > SAME_PLACE_M).map((p) => ({
        id: `poi-${p.id}`,
        kind: "poi" as const,
        location: p.location,
        title: t(p.name),
        lines: [
          p.detour_min !== null ? `${t(poiLabel(p))} · ${t("odbočka +{n} min tam aj späť", { n: p.detour_min })}` : t(poiLabel(p)),
          ...addedStops.filter((s) => s.id === p.id).map((s) => (loop ? t("Vaša zastávka") : `${t("Vaša zastávka")} ${t(WAY_WORDS[s.way ?? "tam"])}`)),
        ],
        colour: POI_COLOUR[p.kind],
        icon: kindSvg(poiIcon(p), 14),
        active: addedStops.some((s) => s.id === p.id),
        action: {
          label: addedStops.some((s) => s.id === p.id) ? `✓ ${t("Zastávka · odobrať")}` : `+ ${t("Pridať zastávku")}`,
          onClick: () => toggleStop(stopFor(p)),
        },
      })),
      // What you came to see (the tower, cave, castle...): its kind's colour and icon, as on the home map.
      ...(goal
        ? [
            {
              id: "goal",
              kind: "goal" as const,
              location: goal,
              title: trail.goal_name ?? trail.name,
              lines: [`${t("Cieľ výletu")} · ${t(GOAL_LABEL[goalKind])}`],
              colour: GOAL_COLOUR[goalKind],
              icon: kindSvg(goalKind, 16),
              active: true,
            },
          ]
        : []),
    ],
    [showAccess, marks, signs, walked, skip, sideMarks, sideKey, sideLegs, sideStops, trailheads, parkingLots, choice, choose, stops, stopChoice, chooseStop, homeStop, pois, thinned, transit, goal, goalKind, trail.goal_name, trail.name, addedStops, toggleStop, loop, t, lang, routesMap, accessMap]
  );

  // Where the ride ends: the chosen parking or stop (the start itself when walking from it).
  const rideAt = useMemo<LatLng | null>(() => {
    if (walking) return start ? { lat: start.lat, lon: start.lon } : null;
    return (transit ? stops[stopChoice]?.location : parkingLots[choice]?.location) ?? destination ?? null;
  }, [walking, start, transit, stops, stopChoice, parkingLots, choice, destination]);

  // The day map's pins: only the ride's end, your stops and the goal, each with the time you are there.
  const dayMarkers = useMemo<MapMarker[]>(() => {
    // The computer's intro card: a picture of the routes on offer (Peter, 23 Dec 2026) and where they lead, the goal's
    // pin, so the lines don't end in nothing (Peter, 24 Dec 2026). The card is inert, so the pin has no click.
    if (!day)
      return introCard
        ? markers.filter((m) => m.id === "goal").map((m) => ({ ...m, onClick: undefined, action: undefined }))
        : allColours
          ? markers.filter((m) => m.kind !== "mark")
          : markers;
    const hhmm = (ms: number) => formatTime(new Date(ms));
    const parkId = transit ? `ts-${stops[stopChoice]?.id}` : `pk-${parkingLots[choice]?.id}`;
    return markers.flatMap((m): MapMarker[] => {
      const plain = { ...m, onClick: undefined, action: undefined, dimmed: false };
      if (m.id === "goal") return [{ ...plain, label: dayModel?.goalTime ? `${m.title} ~${hhmm(dayModel.goalTime)}` : undefined, labelSide: "left" }];
      if (m.id === parkId) return [{ ...plain, label: dayModel ? `${hhmm(dayModel.hs)} · ${hhmm(dayModel.he)}` : undefined }];
      if (m.id.startsWith("poi-")) {
        const stop = addedStops.find((s) => `poi-${s.id}` === m.id);
        if (!stop) return [];
        const times = dayModel?.stops.find((s) => s.name === stop.name)?.times ?? [];
        return [{ ...plain, label: times.length ? `${m.title} ${times.map(hhmm).join(" · ")}` : m.title }];
      }
      return [];
    });
  }, [day, markers, introCard, allColours, transit, stops, stopChoice, parkingLots, choice, dayModel, addedStops]);
  // The walker follows the sun dial's moment (lib/dayClock.ts).
  const dayLayer = useMemo(
    () => (day && dayModel ? (ml: Parameters<typeof attachDayWalker>[0], map: Parameters<typeof attachDayWalker>[1]) => attachDayWalker(ml, map, dayModel, { trail: points, approach: walkLeg, ride: rideAt, drive: driveLeg, side: sideLegs.map((l) => l.points) }) : undefined),
    [day, dayModel, points, walkLeg, rideAt, driveLeg, sideLegs]
  );

  // Opens on the trail and where the car stops. The drive is drawn too, but a long drive would
  // shrink the trail to a speck (testers), so it isn't fitted: zoom out to see it.
  // Fitted once per start and way of travel: picking another parking keeps the view where it is.
  const baseKey = `${start?.lat},${start?.lon},${transit},${trail.slug}`;
  const [driveFitFor, setDriveFitFor] = useState<string | null>(null);
  if (drive.route && driveFitFor !== baseKey) setDriveFitFor(baseKey);
  const fitKey = `${baseKey},${driveFitFor === baseKey}`;
  const bounds = useMemo<BBox | null>(() => {
    // First load: the place and all of its routes, centred on them (Peter, 16 Dec 2026).
    const pts: [number, number][] = [];
    if (goal) pts.push(pair(goal));
    for (const o of others) pts.push(...o.points);
    if (carStop) pts.push(pair(carStop));
    // The trail itself: switching to another route glides over to it (the others stay drawn around it).
    if (trail.bbox) pts.push(pair(trail.bbox.sw), pair(trail.bbox.ne));
    if (pts.length === 0) return null;
    const lats = pts.map((p) => p[0]);
    const lons = pts.map((p) => p[1]);
    return {
      sw: { lat: Math.min(...lats), lon: Math.min(...lons) },
      ne: { lat: Math.max(...lats), lon: Math.max(...lons) },
    };
  }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The frame a plan step asks for: its own choice and what belongs to it, never closer than the trail's own zoom limit.
  const boundsFor = useCallback(
    (f: MapFit): BBox | null => {
      const pts: LatLng[] = [];
      const corners = (b: BBox | null) => b && pts.push(b.sw, b.ne);
      if (f === "routes") {
        // This page's route: the main one when a trip opens, the picked one after a pick (Peter, 19 Dec 2026: "I don't
        // like how it looks zoomed out on all the routes"; replaces 16 Dec's frame round every route). The same box a
        // route pick glides to (onSelectTrail, RouteRows), so the new page doesn't jump.
        corners(trail.bbox);
        // The computer's intro card shows every route, so it frames them all (Peter, 23 Dec 2026).
        if (introCard) for (const o of others) for (const [lat, lon] of o.points) pts.push({ lat, lon });
        if (introCard && goal) pts.push(goal);
        if (pts.length === 0 && goal) pts.push(goal);
      } else if (f === "day") {
        // Only your day: the picked route's own line and the walk from the car, not the place's box with the
        // other routes in it (Peter, 17 Nov, C187: frame tight round the walk).
        for (const [lat, lon] of points) pts.push({ lat, lon });
        for (const [lat, lon] of walkLeg ?? []) pts.push({ lat, lon });
        for (const [lat, lon] of exitLeg ?? []) pts.push({ lat, lon });
        if (pts.length === 0) corners(trail.bbox);
        if (rideAt) pts.push(rideAt);
        for (const s of addedStops) {
          const poi = pois.find((p) => p.id === s.id);
          if (poi) pts.push(poi.location);
        }
        if (goal) pts.push(goal);
      } else if (f === "access") {
        if (trailStart) pts.push(trailStart);
        if (walking) {
          if (start) pts.push(start);
        } else if (transit) pts.push(...stops.slice(0, OFFERED).map((s) => s.location));
        else pts.push(...parkingLots.slice(0, OFFERED).map((p) => p.location));
        if (pts.length === 0) corners(trail.bbox);
      } else {
        corners(trail.bbox);
        pts.push(...pois.map((p) => p.location));
        if (goal) pts.push(goal);
      }
      if (pts.length === 0) return null;
      const lats = pts.map((p) => p.lat);
      const lons = pts.map((p) => p.lon);
      const box = { sw: { lat: Math.min(...lats), lon: Math.min(...lons) }, ne: { lat: Math.max(...lats), lon: Math.max(...lons) } };
      // The day map is framed tight round the walk (C187): its margins (room for the walker's pill on top) are the
      // map's fit padding, and the time labels move to the side of their pin that has room (TrailMap).
      return box;
    },
    [trail.bbox, goal, trailStart, walking, start, transit, stops, parkingLots, pois, rideAt, addedStops, points, walkLeg, exitLeg, introCard, others]
  );
  const focusBounds = useMemo(() => (focus ? boundsFor(focus) : null), [focus, boundsFor]);
  // Right after a route was picked in the plan (this is that route's page): fit that route, not the whole set (lib/planUi.ts).
  const [routePicked] = useState(() => justPickedRoute());
  const pickedBounds = useMemo<BBox | null>(() => {
    if (!routePicked || !(focusProp === "routes" || (!focusProp && !asked))) return null;
    const pts: LatLng[] = trail.bbox ? [trail.bbox.sw, trail.bbox.ne] : goal ? [goal] : [];
    if (pts.length === 0) return null;
    const lats = pts.map((p) => p.lat);
    const lons = pts.map((p) => p.lon);
    return { sw: { lat: Math.min(...lats), lon: Math.min(...lons) }, ne: { lat: Math.max(...lats), lon: Math.max(...lons) } };
  }, [routePicked, focusProp, asked, trail.bbox, goal]);
  // A step map opened after another parking (or stop) was picked starts centred on it.
  const openOn = useMemo(() => {
    if (focusProp !== "access" || walking) return undefined;
    const item = transit ? (stopChoice > 0 ? stops[stopChoice] : undefined) : choice > 0 ? parkingLots[choice] : undefined;
    return item ? { location: item.location, context: item.join?.location ?? trailStart ?? undefined } : undefined;
  }, [focusProp, walking, transit, stopChoice, stops, choice, parkingLots, trailStart]);

  return (
    <TrailMap
      tracks={drawnTracks}
      markers={dayMarkers}
      bounds={pickedBounds ?? focusBounds ?? bounds}
      // The day map frames the picked route again when another is picked, even if its box came out the same.
      refit={day ? trail.slug : asked?.n}
      scope={focusProp}
      focusFloor={(f) => (f ? boundsFor(f) : null)}
      openOn={openOn}
      driveLeg={day ? undefined : driveLeg}
      walkLeg={walkLeg}
      exitLeg={exitLeg}
      sideLegs={sideLegs}
      network={NETWORK_ON && !day && !routesMap ? "context" : undefined}
      onMap={dayLayer ?? zoomWatch}
      onSelectTrail={(slug) => {
        const other = others.find((o) => o.slug === slug);
        if (!other) return;
        if (routesMap) {
          // The same pick as a row of the route list (RouteRows): the plan card stays as it is, the map fits that route.
          setHoveredRoute(null);
          markRoutePicked(slug, document.getElementById("plan-step-route")?.closest("section")?.getBoundingClientRect().top ?? 0);
          const lats = other.points.map((p) => p[0]);
          const lons = other.points.map((p) => p[1]);
          if (other.points.length > 1) focusOnMap({ scope: "routes", location: { lat: lats[0], lon: lons[0] }, fit: [{ lat: Math.min(...lats), lon: Math.min(...lons) }, { lat: Math.max(...lats), lon: Math.max(...lons) }] });
        }
        // Another route of the same trip takes this page's place in the history (Peter, 1 Dec 2026).
        swapRoute(langPath(lang, `/trasa/${slug}`));
        router.replace(langPath(lang, `/trasa/${slug}`), { scroll: false });
      }}
      onHoverTrail={others.length && routeHover ? (slug) => setHoveredRoute(others.some((o) => o.slug === slug) ? slug : null) : undefined}
      // The day map ("Priebeh dňa") has no hover at all.
      hover={!day}
      ariaLabel={t("Mapa trasy")}
      // The first page's map (allColours) keeps its own: sharing the route step's key, it took the kept map on the next route
      // page and the step map started blank, so a route switch blinked instead of gliding (Peter, 19 Dec 2026).
      persistKey={keptMapKey(placeKey, allColours ? "info" : focusProp)}
    />
  );
}
