"use client";

import { CUSTOM_ROUTE_COLOUR } from "@/lib/palette";
import { clearAllActiveCustom, readSaved, removeSaved, SAVED_KEY, setActiveCustom, type SavedRoute } from "@/lib/customSaved";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { GeoJSONSource, Map as MlMap, MapMouseEvent, SymbolLayerSpecification } from "maplibre-gl";
import { PathPlanner, type PathData, type Walk } from "@/lib/customRoute";
import { MAP_STYLE_URL, MARKING_COLOR, mapPixelRatio } from "@/lib/mapLayers";
import { keepMapSharp } from "@/lib/mapSharp";
import { keepGesturesOnResize } from "@/lib/mapGestures";
import { mapLocale } from "@/lib/mapLocale";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { formatDuration } from "@/lib/format";
import { hikeMinutes } from "@/lib/dayPlan";
import { closedRuleIds, crossedRules, type ClosureDates } from "@/lib/customClosures";
import { HeightDial } from "@/components/HeightDial";
import { difficultyText } from "@/lib/tripTerrain";
import type { Difficulty } from "@/lib/tripSchema";
import { googleMapsUrl, mapyUrl, googleTransitUrl, appleTransitUrl } from "@/lib/links";
import { routeNameIn } from "@/lib/lang";
import { hideBasePois } from "@/components/TrailMap";
import { UiIcon } from "@/components/UiIcon";
import { UI_ICON } from "@/lib/uiIcons";
import { KIND_ICON } from "@/lib/kindIcons";
import { moreLabel } from "@/components/PlanStep";
import { Reveal } from "@/components/Reveal";
import { ShowMore } from "@/components/ShowMore";
import { WIDE_QUERY } from "@/lib/layoutQuery";
import { spacesWord } from "@/lib/countWords";

type Mode = "car" | "bus";

/** Where the walk starts: a car park or a stop from the place's path file. */
interface Start {
  name: string | null;
  x: number;
  y: number;
  /** Spaces (car parks) when known. */
  cap: number | null;
  tram: boolean;
  /** Straight line to the goal, m. */
  far: number;
  /** Walking minutes to the goal, the quickest way (from the path file, or worked out here). */
  min: number | null;
  /** Car parks: "yes" paid, "no" free, null when the map data doesn't say. */
  fee?: string | null;
}

interface Via {
  node: number;
  /** A place from the path file (absent for a tap on a path). */
  pt?: number;
}

// Near-black (lib/palette.ts): unlike blue (the site's own links and car parks) and the trail sign colours (red, blue, green, yellow).
const INK = CUSTOM_ROUTE_COLOUR;
const TRAIL_COLOURS = [null, MARKING_COLOR.red, MARKING_COLOR.blue, MARKING_COLOR.green, MARKING_COLOR.yellow];
const KIND_COLOUR: Record<string, string> = {
  vrchol: "#8a5a2b",
  vyhliadka: "#b8336a",
  jedlo: "#e0661b",
  besiedka: "#55822b",
  pramen: "#1f78c8",
  voda: "#1aa0b8",
  zaujimavost: "#c9a000",
  naucny: "#6b5bb5",
  ihrisko: "#d0478a",
};
/** The site's own pictograms (lib/kindIcons.ts) inside each dot, so a kind never depends on its colour alone. */
const KIND_PICTO: Record<string, string> = {
  vrchol: KIND_ICON.vrchol,
  vyhliadka: KIND_ICON.vyhliadka,
  jedlo: KIND_ICON.restauracia,
  besiedka: KIND_ICON.utulna,
  pramen: KIND_ICON.pramen,
  voda: KIND_ICON.pleso,
  zaujimavost: KIND_ICON.ine,
  naucny: UI_ICON.book,
  ihrisko: KIND_ICON.ihrisko,
};
const GROUP_FILL = "#33443a";
/** Pins shrink as you zoom out, so the paths between close places stay visible (Peter, 23 Dec 2026). */
const PIN_SIZE: ["interpolate", ["linear"], ["zoom"], ...number[]] = ["interpolate", ["linear"], ["zoom"], 12, 0.55, 14, 0.75, 16, 1];
/** The place's own walkable paths, drawn faintly under everything: these are what a tap can add. */
const PATH_COLOUR = "#6b5a3e";
const CAR_BLUE = "#1f5fbf";
const BUS_GREEN = "#2f8f5b";
/** Lesser-known places show once a place within this many metres is picked. */
const NEAR_M = 450;
/** Starts offered in the first step: this far from the goal at most. */
const START_MAX_M = 2500;

const km = (m: number, lang: string) => (Math.round(m / 100) / 10).toLocaleString(lang === "en" ? "en-GB" : "sk-SK");
type T = (s: string, v?: Record<string, string | number>) => string;
const dist = (m: number, lang: string) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${km(m, lang)} km`);

/** Written out in full so each line has its English twin in lib/en.ts. */
/** The walk's line every ~25 m (and its last point), small enough to keep with a saved route. */
const noSubscribe = () => () => {};

function thinLine(line: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let last: [number, number] | null = null;
  for (const p of line) {
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= 25) {
      out.push(p);
      last = p;
    }
  }
  if (line.length && out[out.length - 1] !== line[line.length - 1]) out.push(line[line.length - 1]);
  return out;
}

function trailText(k: number, len: string, t: T): string {
  if (k === 1) return t("po červenej {km} km", { km: len });
  if (k === 2) return t("po modrej {km} km", { km: len });
  if (k === 3) return t("po zelenej {km} km", { km: len });
  return t("po žltej {km} km", { km: len });
}

function kindName(k: string, t: T): string {
  switch (k) {
    case "vrchol":
      return t("Vrchol");
    case "vyhliadka":
      return t("Vyhliadka");
    case "jedlo":
      return t("Jedlo");
    case "besiedka":
      return t("Prístrešok");
    case "pramen":
      return t("Prameň");
    case "voda":
      return t("Voda");
    case "naucny":
      return t("Náučný chodník");
    case "ihrisko":
      return t("Ihrisko");
    default:
      return t("Zaujímavosť");
  }
}

/** A round map pin: the colour, a white ring and the pictogram in white (drawn at 2x for sharp screens). */
function pinImage(colour: string, svg: string, px: number): Promise<{ name: string; img: HTMLImageElement } | null> {
  const r = px / 2;
  const icon = px * 0.6;
  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px * 2}" height="${px * 2}" viewBox="0 0 ${px} ${px}">` +
    `<circle cx="${r}" cy="${r}" r="${r - 1.5}" fill="${colour}" stroke="#fff" stroke-width="2.5"/>` +
    `<svg x="${(px - icon) / 2}" y="${(px - icon) / 2}" width="${icon}" height="${icon}" viewBox="0 0 24 24" color="#fff" style="color:#fff">${svg}</svg></svg>`;
  return new Promise((done) => {
    const img = new Image(px * 2, px * 2);
    img.onload = () => done({ name: "", img });
    img.onerror = () => done(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  });
}

/** The path file's ways as faint lines (marked ones in their sign colour) for the map. */
function pathLines(planner: PathPlanner): GeoJSON.FeatureCollection {
  const d = planner.d;
  return {
    type: "FeatureCollection",
    features: d.edges.map((e) => {
      const pts: [number, number][] = [[d.nodes[e[0]][0], d.nodes[e[0]][1]]];
      for (let q = 0; q + 1 < e[4].length; q += 2) pts.push([e[4][q], e[4][q + 1]]);
      pts.push([d.nodes[e[1]][0], d.nodes[e[1]][1]]);
      return {
        type: "Feature",
        properties: { c: e[5] ? (TRAIL_COLOURS[e[5]] ?? "") : "" },
        geometry: { type: "LineString", coordinates: pts.map((q) => planner.toLonLat(q[0], q[1])) },
      };
    }),
  };
}

/** A site pictogram (constant markup from lib/kindIcons.ts or lib/uiIcons.ts). */
function Picto({ svg, size }: { svg: string; size: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className="shrink-0" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function parkName(s: Start, t: T): string {
  if (s.name) return s.name;
  return s.cap ? `${t("Parkovisko")} · ${spacesWord(s.cap, t)}` : t("Parkovisko");
}

/**
 * "Vlastná trasa" (Peter, 22 Dec 2026). Step 1: car or bus, and where to start (every public car park or stop round
 * the goal). Step 2: tap places (or any path) on the map; the phone makes a clean loop through them
 * (lib/customRoute.ts). Only which places are picked matters, never the order.
 */
/** One of the trip's own routes, offered on the start step when it starts at the picked car park or stop. */
export interface ReadyRoute {
  slug: string;
  label: string | null;
  start: string;
  min: number;
  m: number;
  up: number;
  loop: boolean;
  at: { lat: number; lon: number };
  car: boolean;
  bus: boolean;
}
/** A ready route counts as starting at the picked place when its start is this close. */
const READY_NEAR_M = 350;
// The three steps: where you start, the route, and an overview once it's done (Peter, 23 Dec 2026).
type Step = "start" | "route" | "done";
const STEPS: Step[] = ["start", "route", "done"];

export function CustomRoute({
  slug,
  name,
  file,
  goal,
  suggested,
  routes = [],
  rules = [],
  whole = [],
}: {
  slug: string;
  name: string;
  file: string;
  goal: { lat: number; lon: number };
  suggested: { lat: number; lon: number } | null;
  routes?: ReadyRoute[];
  rules?: (ClosureDates & { reason?: string; source_url?: string })[];
  whole?: (ClosureDates & { reason: string })[];
}) {
  const t = useT();
  // A trail closure the path map cannot draw (TANAP's winter closure of a whole valley) in force: no custom route here.
  // Checked in the browser (the page is built ahead); a string keeps the snapshot stable.
  const shutText = useSyncExternalStore(
    noSubscribe,
    () => {
      const ids = new Set(closedRuleIds(whole));
      return whole.filter((r) => ids.has(r.id)).map((r) => r.reason).join("\n");
    },
    () => "",
  );
  const lang = useLang();
  const [planner, setPlanner] = useState<PathPlanner | null>(null);
  const [failed, setFailed] = useState(false);
  const [step, setStepNow] = useState<Step>("start");
  // Which way the last step change went, so the new step slides in from that side.
  const [dir, setDir] = useState<"next" | "back">("next");
  const setStep = (next: Step) => {
    if (next === step) return;
    setDir(STEPS.indexOf(next) > STEPS.indexOf(step) ? "next" : "back");
    setStepNow(next);
    setMapH(null);
    // A new step starts at its top: the window on a phone, the column on a computer.
    const smooth = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    if (window.matchMedia(WIDE_QUERY).matches) colRef.current?.scrollTo({ top: 0, behavior: smooth });
    else if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: smooth });
  };
  const [mode, setMode] = useState<Mode>("car");
  const [pick, setPick] = useState<Record<Mode, number>>({ car: -1, bus: -1 });
  const [vias, setVias] = useState<Via[]>([]);
  const [hist, setHist] = useState<{ vias: Via[]; closed: boolean }[]>([]);
  // A loop back by another way is a switch, off at first: the default is there and back on the same paths (Peter, 26 Dec 2026).
  const [closed, setClosed] = useState(false);
  const [saved, setSaved] = useState(false);
  // The overview's bin asks once more before the route goes (Peter 23 Dec 2026: an easier way to delete a route you made).
  const [askDelete, setAskDelete] = useState(false);
  /** Where the route sits in the saved list once saved (the plan picks it by that). */
  const [savedAt, setSavedAt] = useState(-1);
  const [moreStarts, setMoreStarts] = useState(false);
  /** Peter (23 Dec): usually the order doesn't matter, but sometimes you want to walk the points as tapped. */
  const [inOrder, setInOrder] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  /** The path map as loaded: its closure rules name its own edges (lib/customClosures.ts crossedRules). */
  const rawRef = useRef<PathData | null>(null);
  const grewAt = useRef(0);
  const mapRef = useRef<MlMap | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/data/paths/${file}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: PathData) => {
        if (!live) return;
        rawRef.current = d;
        setPlanner(new PathPlanner(d, { closedRules: closedRuleIds(rules) }));
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps -- the rules come once from the server page

  const goalXY = useMemo(() => (planner ? planner.toXY(goal.lat, goal.lon) : ([0, 0] as [number, number])), [planner, goal.lat, goal.lon]);

  // Every car park and stop round the goal, nearest first.
  const starts = useMemo(() => {
    const out: Record<Mode, Start[]> = { car: [], bus: [] };
    if (!planner) return out;
    const [gx, gy] = goalXY;
    for (const p of planner.d.parks ?? []) out.car.push({ name: p.n, x: p.x, y: p.y, cap: p.cap, fee: p.fee, tram: false, far: Math.hypot(p.x - gx, p.y - gy), min: p.min ?? null });
    for (const s of planner.d.stops ?? []) out.bus.push({ name: s.n, x: s.x, y: s.y, cap: null, tram: s.tram, far: Math.hypot(s.x - gx, s.y - gy), min: s.min ?? null });
    // Round a mountain goal the car parks are far below (Ostrý Roháč: Zverovka 6 km off): then the nearest the path map
    // lists (it keeps those by the trip's routes), so the page never says there is none when the routes have one.
    for (const m of ["car", "bus"] as Mode[]) {
      const all = out[m].sort((a, b) => a.far - b.far);
      const near = all.filter((s) => s.far <= START_MAX_M);
      out[m] = near.length >= 2 ? near : all.slice(0, Math.max(near.length, 6));
    }
    // Walking time to the goal (Peter, 23 Dec 2026) where the path file doesn't carry it; the list then goes by it.
    const goalNode = planner.nearest(gx, gy);
    for (const m of ["car", "bus"] as Mode[]) {
      for (const s of out[m]) {
        if (s.min !== null) continue;
        planner.setPark(planner.nearest(s.x, s.y));
        s.min = planner.oneWay([goalNode])?.min ?? null;
      }
      out[m].sort((a, b) => (a.min ?? 1e9) - (b.min ?? 1e9) || a.far - b.far);
    }
    return out;
  }, [planner, goalXY]);

  // First choice: the trip's own car park (or the nearest one), the stop nearest the goal.
  const picked = useMemo(() => {
    const res: Record<Mode, number> = { ...pick };
    if (res.car < 0 && starts.car.length) {
      res.car = 0;
      if (suggested && planner) {
        const [sx, sy] = planner.toXY(suggested.lat, suggested.lon);
        let bd = Infinity;
        starts.car.forEach((s, i) => {
          const dd = Math.hypot(s.x - sx, s.y - sy);
          if (dd < bd) {
            bd = dd;
            res.car = i;
          }
        });
      }
    }
    if (res.bus < 0 && starts.bus.length) res.bus = 0;
    return res;
  }, [pick, starts, suggested, planner]);

  const start: Start | null = starts[mode][picked[mode]] ?? null;

  // Opened from a saved route's row on the trip page (?r=<its place in the saved list>): that route, on its overview.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !planner || !starts.car.length) return;
    restored.current = true;
    // No ?r= ("+ Vlastná trasa"): a blank map. A saved route opens only on its own place's map.
    const raw = new URLSearchParams(window.location.search).get("r");
    const r = raw === null || raw === "" ? NaN : Number(raw);
    const e = Number.isInteger(r) ? readSaved()[r] : undefined;
    if (!e || !Array.isArray(e.points) || e.place !== slug) return;
    const m: Mode = e.mode === "bus" ? "bus" : "car";
    const [sx, sy] = planner.toXY(e.start[1], e.start[0]);
    let best = -1;
    let bd = Infinity;
    starts[m].forEach((st, i) => {
      const d = Math.hypot(st.x - sx, st.y - sy);
      if (d < bd) [bd, best] = [d, i];
    });
    if (best < 0) return;
    const back: Via[] = e.points.map(([lon, lat]) => {
      const [x, y] = planner.toXY(lat, lon);
      const pt = planner.d.pts.findIndex((p) => Math.hypot(p.x - x, p.y - y) < 3);
      return { node: planner.nearest(x, y), pt: pt >= 0 ? pt : undefined };
    });
    setMode(m);
    setPick((p) => ({ ...p, [m]: best }));
    setVias(back);
    setClosed(e.closed === true);
    setSaved(true);
    setSavedAt(r);
    setDir("next");
    setStepNow("done");
  }, [planner, starts, slug]);
  const startNode = useMemo(() => (planner && start ? planner.nearest(start.x, start.y) : -1), [planner, start]);

  // The route on screen when the points last changed: the next one keeps to it where it can (Peter, 24 Dec 2026).
  const [prevEdges, setPrevEdges] = useState<Set<number> | null>(null);
  const walk: Walk | null = useMemo(() => {
    if (!planner || startNode < 0 || !vias.length) return null;
    planner.setPark(startNode);
    // A picked place behind a closure in force is left out (the note says so), rather than walked to the closure's edge.
    const nodes = vias.filter((v) => v.pt === undefined || !planner.closedAt(planner.d.pts[v.pt].x, planner.d.pts[v.pt].y)).map((v) => v.node);
    if (!nodes.length) return null;
    // In the order given: plain short legs with only a light nudge off paths already walked (Peter, 26 Dec 2026: the
    // strong one sent the route round the hills when the order made it double back).
    if (inOrder) return planner.walk(nodes, closed, undefined, 1.3, true, undefined, -1, !closed);
    return closed ? planner.loop(nodes, null, prevEdges ?? undefined) : planner.oneWay(nodes, true);
  }, [planner, startNode, vias, closed, inOrder, prevEdges]);

  const change = useCallback(
    (next: Via[], nextClosed = closed) => {
      setHist((h) => [...h, { vias, closed }]);
      setPrevEdges(walk?.edges ?? null);
      setVias(next);
      setClosed(nextClosed);
      setSaved(false);
    },
    [vias, closed, walk],
  );

  const choose = (m: Mode, i: number) => {
    if (i >= 3) setMoreStarts(true);
    setPick((p) => ({ ...p, [m]: i }));
    setSaved(false);
  };

  // Taps go through one handler. Step 1: a start picks itself. Step 2: a number removes its point, a group of places
  // zooms in, a place adds itself (once), anywhere else adds the nearest path. The latest state is read through a ref.
  const tapRef = useRef<(e: MapMouseEvent) => void>(() => {});
  const onTap = (e: MapMouseEvent) => {
    const m = mapRef.current;
    if (!m || !planner) return;
    const box: [[number, number], [number, number]] = [
      [e.point.x - 14, e.point.y - 14],
      [e.point.x + 14, e.point.y + 14],
    ];
    if (step === "done") return;
    if (step === "start") {
      const s = m.queryRenderedFeatures(box, { layers: ["cr-start"] })[0];
      if (s) choose(mode, Number(s.properties?.i));
      return;
    }
    const via = m.queryRenderedFeatures(box, { layers: ["cr-via"] })[0];
    if (via) {
      const k = Number(via.properties?.k);
      change(vias.filter((_, j) => j !== k));
      return;
    }
    const group = m.queryRenderedFeatures(box, { layers: ["cr-group"] })[0];
    if (group && group.geometry.type === "Point") {
      m.easeTo({ center: group.geometry.coordinates as [number, number], zoom: m.getZoom() + 1.6 });
      return;
    }
    const place = m.queryRenderedFeatures(box, { layers: ["cr-pt", "cr-minor"] })[0];
    if (place) {
      const id = Number(place.properties?.id);
      if (vias.some((v) => v.pt === id)) return;
      const p = planner.d.pts[id];
      change([...vias, { node: planner.nearest(p.x, p.y), pt: id }]);
      return;
    }
    const [x, y] = planner.toXY(e.lngLat.lat, e.lngLat.lng);
    const node = planner.nearest(x, y);
    const q = planner.d.nodes[node];
    // Far from any path (a field, a town): nothing to add.
    if (Math.hypot(q[0] - x, q[1] - y) > 200 || vias.some((v) => v.node === node)) return;
    change([...vias, { node }]);
  };
  useEffect(() => {
    tapRef.current = onTap;
  });

  // The map, once the path file is in.
  useEffect(() => {
    if (!planner || !boxRef.current) return;
    let live = true;
    let m: MlMap | null = null;
    (async () => {
      const ml = await import("maplibre-gl");
      if (!live || !boxRef.current) return;
      const [gx, gy] = planner.toXY(goal.lat, goal.lon);
      m = new ml.Map({
        container: boxRef.current,
        style: MAP_STYLE_URL,
        pixelRatio: mapPixelRatio(),
        attributionControl: { compact: true },
        // We resize the map ourselves, once a move ends (Peter, 27 Dec 2026: the map behind the pull tab redrew at a few
        // frames a second when the library followed every change of its box).
        trackResize: false,
        locale: mapLocale(lang),
        bounds: [planner.toLonLat(gx - 1500, gy + 1500), planner.toLonLat(gx + 1500, gy - 1500)],
        fitBoundsOptions: { padding: 16 },
      });
      keepMapSharp(m);
      // A finger on the map keeps moving it when the box takes its new size (Peter, 29 Dec 2026).
      keepGesturesOnResize(m);
      // The credits button opens by itself on a wide map; keep it a small "i" until tapped (Peter, 26 Dec 2026).
      const shut = () => boxRef.current?.querySelectorAll(".maplibregl-ctrl-attrib").forEach((e) => {
        e.classList.remove("maplibregl-compact-show");
        e.removeAttribute("open");
      });
      m.once("load", shut);
      m.once("idle", shut);
      const pins = await Promise.all([
        ...Object.entries(KIND_COLOUR).map(async ([k, c]) => {
          const big = await pinImage(c, KIND_PICTO[k] ?? KIND_PICTO.zaujimavost, 26);
          const small = await pinImage(c, KIND_PICTO[k] ?? KIND_PICTO.zaujimavost, 21);
          return [big && { ...big, name: `cr-${k}` }, small && { ...small, name: `cr-${k}-s` }];
        }),
        Promise.all([pinImage(CAR_BLUE, UI_ICON.car, 28), pinImage(BUS_GREEN, UI_ICON.bus, 28)]).then(([car, bus]) => [car && { ...car, name: "cr-car" }, bus && { ...bus, name: "cr-bus" }]),
      ]);
      if (!live) return;
      m.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-right");
      m.on("load", () => {
        if (!m) return;
        hideBasePois(m);
        for (const pair of pins) for (const p of pair) if (p && !m.hasImage(p.name)) m.addImage(p.name, p.img, { pixelRatio: 2 });
        const empty = { type: "FeatureCollection" as const, features: [] };
        for (const id of ["cr-route", "cr-circle", "cr-marked", "cr-vias", "cr-starts", "cr-goal"]) m.addSource(id, { type: "geojson", data: empty });
        // A small white chevron for the way round (Peter, 24 Dec 2026: subtle arrows on the round part).
        if (!m.hasImage("cr-arrow")) {
          const cv = document.createElement("canvas");
          cv.width = cv.height = 24;
          const g = cv.getContext("2d");
          if (g) {
            g.strokeStyle = "#ffffff";
            g.lineWidth = 3;
            g.lineCap = "round";
            g.lineJoin = "round";
            g.beginPath();
            g.moveTo(8, 6);
            g.lineTo(15, 12);
            g.lineTo(8, 18);
            g.stroke();
            m.addImage("cr-arrow", g.getImageData(0, 0, 24, 24), { pixelRatio: 2 });
          }
        }
        // Places merge into "N+" bubbles when zoomed out (Peter, 22 Dec: bigger dots, grouped when far).
        m.addSource("cr-pts", { type: "geojson", data: empty, cluster: true, clusterRadius: 16, clusterMaxZoom: 13 });
        // Lesser-known places: shown once zoomed in close (and always round a picked place, in cr-pts).
        m.addSource("cr-minor", { type: "geojson", data: empty });
        m.addSource("cr-paths", { type: "geojson", data: pathLines(planner) });
        m.addLayer({
          id: "cr-paths",
          type: "line",
          source: "cr-paths",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ["case", ["==", ["get", "c"], ""], PATH_COLOUR, ["get", "c"]],
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.35, 15, 0.6],
            "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.6, 14, 1.2, 17, 2.4],
            "line-dasharray": [2, 1.5],
          },
        });
        m.addLayer({ id: "cr-route-case", type: "line", source: "cr-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 9 } });
        m.addLayer({ id: "cr-route", type: "line", source: "cr-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": INK, "line-width": 5 } });
        m.addLayer({
          id: "cr-arrows",
          type: "symbol",
          source: "cr-circle",
          layout: { "symbol-placement": "line", "symbol-spacing": 90, "icon-image": "cr-arrow", "icon-size": 1.1, "icon-allow-overlap": true, "icon-rotation-alignment": "map" },
          paint: { "icon-opacity": 0.85 },
        });
        // Where the route follows a marked trail, the sign: white with the trail's colour, as painted on the trees.
        m.addLayer({ id: "cr-marked-white", type: "line", source: "cr-marked", layout: { "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 7 } });
        m.addLayer({ id: "cr-marked", type: "line", source: "cr-marked", layout: { "line-join": "round" }, paint: { "line-color": ["get", "c"], "line-width": 4 } });
        m.addLayer({
          id: "cr-group",
          type: "circle",
          source: "cr-pts",
          filter: ["has", "point_count"],
          paint: { "circle-color": GROUP_FILL, "circle-radius": 14, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 },
        });
        m.addLayer({
          id: "cr-group-n",
          type: "symbol",
          source: "cr-pts",
          filter: ["has", "point_count"],
          layout: { "text-field": ["concat", ["to-string", ["get", "point_count"]], "+"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true },
          paint: { "text-color": "#ffffff" },
        });
        m.addLayer({
          id: "cr-minor",
          type: "symbol",
          source: "cr-minor",
          minzoom: 15,
          layout: { "icon-image": ["concat", "cr-", ["get", "k"], "-s"], "icon-allow-overlap": true, "icon-size": PIN_SIZE },
        });
        m.addLayer({
          id: "cr-pt",
          type: "symbol",
          source: "cr-pts",
          filter: ["!", ["has", "point_count"]],
          layout: { "icon-image": ["case", ["==", ["get", "m"], 1], ["concat", "cr-", ["get", "k"]], ["concat", "cr-", ["get", "k"], "-s"]], "icon-allow-overlap": true, "icon-size": PIN_SIZE },
        });
        m.addLayer({
          id: "cr-pt-label",
          type: "symbol",
          source: "cr-pts",
          filter: ["all", ["!", ["has", "point_count"]], ["==", ["get", "m"], 1]],
          layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.3], "text-anchor": "top", "text-optional": true },
          paint: { "text-color": "#17251c", "text-halo-color": "#ffffff", "text-halo-width": 1.6 },
        });
        // Names of the smaller places once zoomed in (Peter, 23 Dec 2026: they never showed).
        const smallLabel = { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true, "text-max-width": 8 } satisfies SymbolLayerSpecification["layout"];
        const smallPaint = { "text-color": "#33443a", "text-halo-color": "#ffffff", "text-halo-width": 1.5 };
        m.addLayer({ id: "cr-pt-label-s", type: "symbol", source: "cr-pts", minzoom: 15, filter: ["all", ["!", ["has", "point_count"]], ["!=", ["get", "m"], 1]], layout: smallLabel, paint: smallPaint });
        m.addLayer({ id: "cr-minor-label", type: "symbol", source: "cr-minor", minzoom: 15.5, layout: smallLabel, paint: smallPaint });
        m.addLayer({ id: "cr-goal", type: "circle", source: "cr-goal", paint: { "circle-color": "#17251c", "circle-radius": 7, "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
        m.addLayer({
          id: "cr-goal-n",
          type: "symbol",
          source: "cr-goal",
          layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 13, "text-offset": [0, 1.2], "text-anchor": "top" },
          paint: { "text-color": "#17251c", "text-halo-color": "#ffffff", "text-halo-width": 1.8 },
        });
        // The chosen start ringed and on top; the others a little smaller and lighter.
        m.addLayer({
          id: "cr-start-ring",
          type: "circle",
          source: "cr-starts",
          filter: ["==", ["get", "on"], 1],
          paint: { "circle-color": "rgba(0,0,0,0)", "circle-radius": 19, "circle-stroke-color": ["case", ["==", ["get", "bus"], 1], BUS_GREEN, CAR_BLUE], "circle-stroke-width": 3 },
        });
        m.addLayer({
          id: "cr-start",
          type: "symbol",
          source: "cr-starts",
          layout: {
            "icon-image": ["case", ["==", ["get", "bus"], 1], "cr-bus", "cr-car"],
            "icon-size": ["interpolate", ["linear"], ["zoom"], 12, ["case", ["==", ["get", "on"], 1], 0.85, 0.5], 15, ["case", ["==", ["get", "on"], 1], 1, 0.8]],
            "icon-allow-overlap": true,
            "symbol-sort-key": ["get", "on"],
          },
          paint: { "icon-opacity": ["case", ["==", ["get", "on"], 1], 1, 0.8] },
        });
        m.addLayer({ id: "cr-via", type: "circle", source: "cr-vias", paint: { "circle-color": INK, "circle-radius": 12, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
        m.addLayer({
          id: "cr-via-n",
          type: "symbol",
          source: "cr-vias",
          layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true },
          paint: { "text-color": "#ffffff" },
        });
        // The touch that grew the phone map only grows it: it adds no point (Peter, 24 Dec 2026).
        m.on("click", (e) => Date.now() - grewAt.current > 700 && tapRef.current(e));
        // Paths too: a tap on one adds a point there.
        for (const l of ["cr-pt", "cr-minor", "cr-via", "cr-start", "cr-group", "cr-paths", "cr-route"]) {
          m.on("mouseenter", l, () => m && (m.getCanvas().style.cursor = "pointer"));
          m.on("mouseleave", l, () => m && (m.getCanvas().style.cursor = ""));
        }
        mapRef.current = m;
        setMapReady(true);
      });
    })();
    return () => {
      live = false;
      mapRef.current = null;
      setMapReady(false);
      m?.remove();
    };
  }, [planner, lang, goal.lat, goal.lon]);

  // Keep the map's layers in step with the step, the route and the picks.
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady || !planner) return;
    const ll = (x: number, y: number) => planner.toLonLat(x, y);
    const set = (id: string, features: GeoJSON.Feature[]) => (m.getSource(id) as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
    const onRoute = step !== "start";
    set("cr-goal", [{ type: "Feature", properties: { n: name }, geometry: { type: "Point", coordinates: [goal.lon, goal.lat] } }]);
    set("cr-route", onRoute && walk ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: walk.line.map(([x, y]) => ll(x, y)) } }] : []);
    // Arrows only on the round part of a loop (a stem out and back has no one direction).
    set(
      "cr-circle",
      onRoute && walk && closed && walk.circle[1] - walk.circle[0] > 1
        ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: walk.line.slice(walk.circle[0], walk.circle[1] + 1).map(([x, y]) => ll(x, y)) } }]
        : [],
    );
    set(
      "cr-marked",
      onRoute && walk
        ? walk.marked.map((r) => ({ type: "Feature", properties: { c: TRAIL_COLOURS[r.colour] }, geometry: { type: "LineString", coordinates: r.line.map(([x, y]) => ll(x, y)) } }))
        : [],
    );
    const pickedPts = new Set(vias.map((v) => v.pt).filter((v): v is number => v !== undefined));
    const anchors = [...pickedPts].map((i) => planner.d.pts[i]);
    const shown = planner.d.pts.map((p, id) => ({ p, id })).filter(({ id }) => step === "route" && !pickedPts.has(id));
    const always = ({ p }: { p: PathData["pts"][number] }) => p.m === 1 || anchors.some((a) => Math.hypot(a.x - p.x, a.y - p.y) < NEAR_M);
    const feature = ({ p, id }: { p: PathData["pts"][number]; id: number }): GeoJSON.Feature => ({
      type: "Feature",
      properties: { id, n: p.n, m: p.m, k: KIND_COLOUR[p.k] ? p.k : "zaujimavost" },
      geometry: { type: "Point", coordinates: ll(p.x, p.y) },
    });
    set("cr-pts", shown.filter(always).map(feature));
    set("cr-minor", shown.filter((x) => !always(x)).map(feature));
    // Numbers follow the route; a place's number sits on the place.
    const order = vias.map((_, k) => k);
    if (walk && !inOrder) order.sort((a, b) => walk.nodes.indexOf(vias[a].node) - walk.nodes.indexOf(vias[b].node));
    set(
      "cr-vias",
      !onRoute
        ? []
        : order.map((k, n) => {
            const v = vias[k];
            const at = v.pt !== undefined ? [planner.d.pts[v.pt].x, planner.d.pts[v.pt].y] : planner.d.nodes[v.node];
            return { type: "Feature", properties: { k, n: String(n + 1) }, geometry: { type: "Point", coordinates: ll(at[0], at[1]) } };
          }),
    );
    // Step 1 shows every start of the chosen kind; step 2 only the one picked.
    set(
      "cr-starts",
      starts[mode]
        .map((s, i) => ({ s, i }))
        .filter(({ i }) => !onRoute || i === picked[mode])
        .map(({ s, i }) => ({ type: "Feature", properties: { i, on: i === picked[mode] ? 1 : 0, bus: mode === "bus" ? 1 : 0 }, geometry: { type: "Point", coordinates: ll(s.x, s.y) } })),
    );
  }, [walk, vias, step, mode, starts, picked, planner, mapReady, name, goal.lat, goal.lon, inOrder, closed]);

  // The overview frames the whole route.
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady || !planner || step !== "done" || !walk) return;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of walk.line) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    // A still picture of the whole route (Peter, 26 Dec 2026: the overview is about the route, not the map), so no
    // map buttons to keep clear of; the phone map goes back to its resting height first.
    setMapH(null);
    m.fitBounds([planner.toLonLat(x0 - 60, y1 + 60), planner.toLonLat(x1 + 60, y0 - 60)], { padding: 24, duration: 0 });
  }, [step, mapReady, planner]); // eslint-disable-line react-hooks/exhaustive-deps

  // The overview's map can't be moved or zoomed; the other steps get their hands back.
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady) return;
    const still = step === "done";
    for (const h of [m.dragPan, m.scrollZoom, m.boxZoom, m.dragRotate, m.keyboard, m.doubleClickZoom, m.touchZoomRotate]) {
      if (still) h.disable();
      else h.enable();
    }
  }, [step, mapReady]);

  // Into step 2: frame the chosen start and the goal. Only when the step or the start changes, not on every tap.
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady || !planner || step !== "route" || startNode < 0) return;
    const [gx, gy] = goalXY;
    const [sx, sy] = planner.d.nodes[startNode];
    const pad = 500;
    m.fitBounds([planner.toLonLat(Math.min(gx, sx) - pad, Math.max(gy, sy) + pad), planner.toLonLat(Math.max(gx, sx) + pad, Math.min(gy, sy) - pad)], {
      padding: 16,
      duration: 400,
    });
  }, [step, mapReady, startNode, planner, goalXY]);

  const undo = () => {
    const last = hist[hist.length - 1];
    if (!last) return;
    setHist(hist.slice(0, -1));
    setVias(last.vias);
    setClosed(last.closed);
  };

  const save = () => {
    if (!walk || !planner || !start) return;
    // Where the day's "cieľ" is (Peter 23 Dec 2026): the trip's own goal when the walk passes within 200 m of it, else
    // the most popular place picked; the saved trip turns there. Index into the saved line.
    const goalOf = (line: [number, number][]): { goalAt?: number; goalShare?: number; goalName?: string } => {
      const share = (i: number) => {
        let to = 0;
        let all = 0;
        for (let k = 1; k < line.length; k++) {
          const d = Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
          all += d;
          if (k <= i) to += d;
        }
        return all > 0 ? Math.round((to / all) * 1000) / 1000 : 0.5;
      };
      const near = (x: number, y: number) => {
        let bi = -1;
        let bd = Infinity;
        line.forEach(([lx, ly], i) => {
          const d = Math.hypot(lx - x, ly - y);
          if (d < bd) [bd, bi] = [d, i];
        });
        return { i: bi, d: bd };
      };
      const [gx, gy] = planner.toXY(goal.lat, goal.lon);
      const own = near(gx, gy);
      if (own.i >= 0 && own.d <= 200) return { goalAt: own.i, goalShare: share(own.i), goalName: name };
      const best = vias
        .filter((v) => v.pt !== undefined && planner.d.pts[v.pt].n)
        .map((v) => planner.d.pts[v.pt!])
        .sort((a, b) => b.p - a.p)[0];
      if (!best) return {};
      const at = near(best.x, best.y);
      return at.i >= 0 ? { goalAt: at.i, goalShare: share(at.i), goalName: best.n } : {};
    };
    // Only the route's own points (start and picks): nothing about the visitor.
    const entry: SavedRoute = {
      place: slug,
      placeName: name,
      mode,
      start: planner.toLonLat(start.x, start.y),
      startName: startLabel,
      fee: mode === "car" ? (start.fee === "yes" ? true : start.fee === "no" ? false : null) : null,
      // A place keeps its own spot, so it comes back as that place.
      points: vias.map((v) => (v.pt !== undefined ? planner.toLonLat(planner.d.pts[v.pt].x, planner.d.pts[v.pt].y) : planner.toLonLat(planner.d.nodes[v.node][0], planner.d.nodes[v.node][1]))),
      closed,
      // Not a loop: there and back, so it ends at the start like a loop does.
      ...(!closed ? { back: true } : {}),
      min: walk.min,
      m: Math.round(walk.len),
      up: walk.up,
      names: routeOrder.map((k) => (vias[k].pt !== undefined ? planner.d.pts[vias[k].pt!].n : "")).filter(Boolean),
      ...goalOf(thinLine(walk.line)),
      // The height along the walk (share of the way, metres), for the day's sun dial: about 80 points.
      ele: walk.profile
        .filter((_, i, all) => i % Math.max(1, Math.ceil(all.length / 80)) === 0 || i === all.length - 1)
        .map(([d, e]) => [Math.round((d / Math.max(1, walk.len)) * 1000) / 1000, Math.round(e)] as [number, number]),
      line: thinLine(walk.line).map(([x, y]) => planner.toLonLat(x, y).map((v) => Math.round(v * 1e5) / 1e5) as [number, number]),
      // Every closure rule the walk uses, so a plan for any later day warns (review, Dec 2026).
      closures: rawRef.current
        ? crossedRules(rawRef.current, walk.line).flatMap((id) => {
            const r = rules.find((x) => x.id === id);
            return r ? [{ id: r.id, trail_id: slug, kind: r.kind, starts_on: r.starts_on, ends_on: r.ends_on, reason: r.reason ?? "", source_url: r.source_url ?? "", verified_on: r.verified_on }] : [];
          })
        : [],
    };
    try {
      const list = readSaved().filter((e) => JSON.stringify([e.place, e.start, e.points, e.closed]) !== JSON.stringify([entry.place, entry.start, entry.points, entry.closed]));
      const next = [...list, entry].slice(-30);
      localStorage.setItem(SAVED_KEY, JSON.stringify(next));
      clearAllActiveCustom();
      window.dispatchEvent(new StorageEvent("storage"));
      setSavedAt(next.length - 1);
      setSaved(true);
    } catch {
      setSaved(false);
    }
  };

  const profile = useMemo(() => {
    if (!walk || walk.profile.length < 2) return null;
    const L = walk.len || 1;
    const zs = walk.profile.map((p) => p[1]);
    const lo = Math.min(...zs);
    const hi = Math.max(...zs);
    const span = Math.max(hi - lo, 20);
    const line = walk.profile.map(([d, z]) => `${((d / L) * 320).toFixed(1)},${(44 - ((z - lo) / span) * 40).toFixed(1)}`).join(" ");
    return { line, area: `0,44 ${line} 320,44`, lo, hi };
  }, [walk]);

  const marked = walk ? [1, 2, 3, 4].filter((k) => (walk.trail[k] ?? 0) > 50) : [];
  const unmarked = walk ? walk.len - marked.reduce((a, k) => a + walk.trail[k], 0) : 0;
  const kinds = useMemo(() => (planner ? Object.keys(KIND_COLOUR).filter((k) => planner.d.pts.some((p) => p.k === k)) : []), [planner]);
  // The picks in the order the route walks them (or as the visitor arranged them).
  const routeOrder = useMemo(() => {
    const o = vias.map((_, k) => k);
    if (walk && !inOrder) o.sort((a, b) => walk.nodes.indexOf(vias[a].node) - walk.nodes.indexOf(vias[b].node));
    return o;
  }, [vias, walk, inOrder]);
  // Peter (23 Dec 2026): no switch for the order. Moving a point in the list fixes the order from then on.
  const move = (n: number, by: -1 | 1) => {
    const list = routeOrder.map((k) => vias[k]);
    const j = n + by;
    if (j < 0 || j >= list.length) return;
    [list[n], list[j]] = [list[j], list[n]];
    change(list);
    setInOrder(true);
  };
  // Dragging a point by its ≡ handle (design B, Peter 26 Dec 2026): let go and it lands where it was dropped.
  const [drag, setDrag] = useState<{ n: number; y: number; h: number; dy: number } | null>(null);
  const moveTo = (n: number, to: number) => {
    const list = routeOrder.map((k) => vias[k]);
    const [it] = list.splice(n, 1);
    list.splice(to, 0, it);
    change(list);
    setInOrder(true);
  };
  // All places, filtered by kind and a search, nearest to the route first (or to the start before there is one).
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [morePlaces, setMorePlaces] = useState(false);
  // Map first (Peter picked B, 26 Dec 2026): the places list and the order list open only when asked for.
  const [addOpen, setAddOpen] = useState(false);
  const places = useMemo(() => {
    if (!planner) return [];
    const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const q = fold(query.trim());
    const line = walk?.line ?? (start ? [[start.x, start.y]] : []);
    const near = (x: number, y: number) => {
      let best = Infinity;
      for (let i = 0; i < line.length; i++) {
        const [ax, ay] = line[i];
        const [bx, by] = line[i + 1] ?? line[i];
        const dx = bx - ax, dy = by - ay;
        const L = dx * dx + dy * dy;
        const u = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
        best = Math.min(best, Math.hypot(ax + u * dx - x, ay + u * dy - y));
      }
      return best;
    };
    // Picked first; then popular and close (Peter, 23 Dec 2026). A gentle tip for a few right by the route: something
    // well known, or food when none is picked yet on a walk over an hour.
    const picked = new Set(vias.map((v) => v.pt).filter((v): v is number => v !== undefined));
    const pickedKinds = new Set([...picked].map((i) => planner.d.pts[i].k));
    const rows = planner.d.pts
      .map((p, id) => ({ id, p, k: KIND_COLOUR[p.k] ? p.k : "zaujimavost" }))
      .filter(({ p, k }) => (!kindFilter || k === kindFilter) && (!q || fold(p.n).includes(q) || fold(kindName(k, t)).includes(q)))
      .map(({ id, p, k }) => {
        const d = near(p.x, p.y);
        const pop = (p.p + (p.m === 1 ? 3 : 0)) / 13;
        const value = (0.25 + pop) * Math.exp(-d / (walk ? 250 : 600));
        let tip: "" | "food" | "popular" = "";
        if (walk && !picked.has(id) && d < 150) {
          if (k === "jedlo" && !pickedKinds.has("jedlo") && walk.min >= 60) tip = "food";
          else if (pop >= 0.6) tip = "popular";
        }
        return { id, p, d, value: value + (tip ? 0.3 : 0), on: picked.has(id), tip };
      })
      .sort((a, b) => Number(b.on) - Number(a.on) || b.value - a.value);
    // At most two tips, so they stay suggestions.
    let tips = 0;
    for (const r of rows) if (r.tip && ++tips > 2) r.tip = "";
    return rows;
  }, [planner, query, kindFilter, walk, start, t, vias]);
  const togglePlace = (id: number) => {
    if (!planner) return;
    if (vias.some((v) => v.pt === id)) change(vias.filter((v) => v.pt !== id));
    else change([...vias, { node: planner.nearest(planner.d.pts[id].x, planner.d.pts[id].y), pt: id }]);
  };
  const showPlace = (id: number) => {
    const m = mapRef.current;
    if (!m || !planner) return;
    const p = planner.d.pts[id];
    m.easeTo({ center: planner.toLonLat(p.x, p.y), zoom: Math.max(m.getZoom(), 16), duration: 500 });
    if (!wide()) window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const startLabel = start ? (mode === "bus" ? start.name ?? "" : parkName(start, t)) : "";
  // "okruh z parkoviska (50 miest)", not "okruh · od Parkovisko · 50 miest" (walk-through 23 Dec 2026).
  const startFrom = !start
    ? ""
    : mode === "bus"
      ? t("zo zastávky {name}", { name: start.name ?? "" })
      : start.name
        ? t("z parkoviska {name}", { name: start.name })
        : start.cap
          ? `${t("z parkoviska")} (${spacesWord(start.cap, t)})`
          : t("z parkoviska");

  const headRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const colRef = useRef<HTMLDivElement>(null);
  const [headH, setHeadH] = useState(96);
  // The phone map grows like the trip's phone steps (Peter, 24 Dec 2026): a touch on it makes it big, the tab under it
  // drags it or snaps it back, and a swipe off the map while it is big puts it back first. null = its resting height.
  const [mapH, setMapH] = useState<number | null>(null);
  // Drawing step on a phone (Peter, 26 Dec 2026): touching the list or the sheet makes the sheet big (the map shrinks);
  // touching the map makes the map big again.
  const [sheetUp, setSheetUp] = useState(false);
  // Capped at 36 % of the screen's height, so a short or sideways phone keeps room for the steps (device check, 26 Dec 2026).
  // On the drawing step the map comes first (design B, Peter 26 Dec 2026): about half the screen, the panel under it stays small.
  const mapBase = () => {
    const seen = window.visualViewport?.height ?? window.innerHeight;
    if (step === "route") return Math.round(Math.max(160, Math.min(520, seen * 0.5 - 52 * Math.min(vias.length, 3))));
    return Math.round(Math.min(Math.max(220, Math.min(340, window.innerWidth * 0.6)), Math.max(120, seen * 0.36)));
  };
  const mapMax = () => {
    const seen = window.visualViewport?.height ?? window.innerHeight;
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--topbar")) || 0;
    const foot = footRef.current?.offsetHeight ?? 84;
    return Math.max(mapBase(), seen - top - headH - foot - 72);
  };
  const mapOpen = mapH !== null && mapH > 0;
  useEffect(() => setSheetUp(false), [step]);
  // Touches on the sheet (Peter, 26 Dec 2026): a tap or a scroll up makes the sheet big; a swipe down that STARTS with
  // the page at the very top moves it down (sheet up -> resting -> map big), like a map app. A scroll that only arrives
  // at the top does nothing.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || step !== "route") return;
    let y0 = 0, atTop = false, done = false, moved = false;
    const start = (e: TouchEvent) => {
      if (wide()) return;
      y0 = e.touches[0].clientY;
      atTop = window.scrollY <= 1;
      done = moved = false;
    };
    const move = (e: TouchEvent) => {
      if (wide() || done) return;
      const dy = e.touches[0].clientY - y0;
      if (Math.abs(dy) > 8) moved = true;
      if (dy < -10) {
        done = true;
        setMapH(null);
        setSheetUp(true);
      } else if (atTop && dy > 36) {
        done = true;
        if (sheetUpRef.current) setSheetUp(false);
        else setMapH(mapMaxRef.current());
      }
    };
    const end = () => {
      if (wide() || done || moved) return;
      setMapH(null);
      setSheetUp(true);
    };
    body.addEventListener("touchstart", start, { passive: true });
    body.addEventListener("touchmove", move, { passive: true });
    body.addEventListener("touchend", end, { passive: true });
    return () => {
      body.removeEventListener("touchstart", start);
      body.removeEventListener("touchmove", move);
      body.removeEventListener("touchend", end);
    };
  }, [step]);
  const sheetLow = () => Math.round(Math.max(140, (window.visualViewport?.height ?? window.innerHeight) * 0.24));
  const growMap = () => {
    setSheetUp(false);
    if (wide() || mapOpen) return;
    grewAt.current = Date.now();
    preSize();
    setMapH(mapMax());
    window.setTimeout(() => resizeHold.current && settleMap(), 450);
  };
  const resizeHold = useRef(false);
  const sheetUpRef = useRef(sheetUp);
  sheetUpRef.current = sheetUp;
  const mapMaxRef = useRef(mapMax);
  mapMaxRef.current = mapMax;
  // While the map's box changes height (pull tab, a tap on the map, the sheet going up) the map itself is not redrawn:
  // it is made as tall as it can get first, and each frame it is shifted so its middle sits in the middle of the part
  // that shows. Place and zoom stay; it takes the box's real size once at the end (Peter, 27 Dec 2026).
  const sizeLoop = useRef(0);
  const preSize = () => {
    if (wide() || sizeLoop.current) return;
    resizeHold.current = true;
    const m = mapRef.current;
    const box = boxRef.current;
    const outer = box?.parentElement;
    if (!m || !box || !outer) return;
    const big = Math.round(Math.max(mapMax(), outer.offsetHeight));
    box.style.height = `${big}px`;
    m.resize().redraw();
    const follow = () => {
      box.style.transform = `translateY(${Math.round(-(big - outer.offsetHeight) / 2)}px)`;
      sizeLoop.current = requestAnimationFrame(follow);
    };
    follow();
  };
  const settleMap = () => {
    resizeHold.current = false;
    cancelAnimationFrame(sizeLoop.current);
    sizeLoop.current = 0;
    const m = mapRef.current;
    const box = boxRef.current;
    if (!m || !box) return;
    box.style.height = "";
    box.style.transform = "";
    m.resize().redraw();
  };
  const settleRef = useRef(settleMap);
  settleRef.current = settleMap;
  const preRef = useRef(preSize);
  preRef.current = preSize;
  const tabDrag = useRef<{ y: number; from: number; moved: boolean; want?: number; frame?: number } | null>(null);
  // While the map is big the page holds still; a swipe or a wheel off the map puts the map back.
  useEffect(() => {
    if (!mapOpen) return;
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = "hidden";
    let y0: number | null = null;
    const off = (t: EventTarget | null) => !(t instanceof Element && t.closest("[data-cr-map]"));
    const start = (e: TouchEvent) => {
      y0 = off(e.target) ? e.touches[0].clientY : null;
    };
    const move = (e: TouchEvent) => {
      if (y0 !== null && Math.abs(e.touches[0].clientY - y0) > 8) {
        y0 = null;
        setMapH(null);
      }
    };
    const wheel = (e: WheelEvent) => {
      if (off(e.target)) setMapH(null);
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("wheel", wheel, { passive: true });
    return () => {
      root.style.overflow = prev;
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("wheel", wheel);
    };
  }, [mapOpen]);
  // Heights of the step bar and the bottom bar, so the map sits under one and the list ends above the other.
  useEffect(() => {
    const measure = () => {
      setHeadH(headRef.current?.offsetHeight ?? 96);
      document.documentElement.style.setProperty("--cr-foot", `${footRef.current?.offsetHeight ?? 84}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (headRef.current) ro.observe(headRef.current);
    if (footRef.current) ro.observe(footRef.current);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--cr-foot");
    };
  }, []);
  // The map follows its box (phone vs computer layout, rotating the phone).
  useEffect(() => {
    const box = boxRef.current;
    if (!box || !mapReady) return;
    // While the box is dragged or slides to a new height the map keeps its size (redrawing it every frame made the
    // pull tab crawl on phones); it takes the new size once, when the box stops.
    const ro = new ResizeObserver(() => {
      if (!resizeHold.current) mapRef.current?.resize().redraw();
    });
    ro.observe(box);
    const outer = box.parentElement;
    const run = (e: TransitionEvent) => e.target === outer && e.propertyName === "height" && preRef.current();
    const end = (e: TransitionEvent) => e.target === outer && e.propertyName === "height" && settleRef.current();
    outer?.addEventListener("transitionrun", run);
    outer?.addEventListener("transitionend", end);
    outer?.addEventListener("transitioncancel", end);
    return () => {
      ro.disconnect();
      outer?.removeEventListener("transitionrun", run);
      outer?.removeEventListener("transitionend", end);
      outer?.removeEventListener("transitioncancel", end);
    };
  }, [mapReady]);
  // A pill above the bottom bar while the step goes on below it (Peter, 23 Dec 2026: "better indicator of scrolling"),
  // counting the car parks or stops still out of sight. On a computer the column scrolls, on a phone the page.
  const [more, setMore] = useState<false | number>(false);
  const wide = () => typeof window !== "undefined" && window.matchMedia(WIDE_QUERY).matches;
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const body = bodyRef.current;
      const foot = footRef.current;
      if (!body || !foot) return;
      const col = colRef.current;
      const left = wide() && col ? col.scrollHeight - col.clientHeight - col.scrollTop : document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      if (left <= 40) {
        setMore(false);
        return;
      }
      const edge = foot.getBoundingClientRect().top;
      let below = 0;
      body.querySelectorAll("[data-cr-row]").forEach((r) => {
        if (r.getBoundingClientRect().top > edge - 8) below++;
      });
      setMore(below);
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    const body = bodyRef.current;
    const col = colRef.current;
    const ro = new ResizeObserver(later);
    if (body) ro.observe(body);
    window.addEventListener("scroll", later, { passive: true });
    col?.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener("scroll", later);
      col?.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
    };
  }, [step, mode, moreStarts, vias.length]);
  const scrollOn = () => {
    const by = Math.max(120, Math.round(window.innerHeight * 0.4));
    const col = colRef.current;
    const smooth = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    if (wide() && col) col.scrollBy({ top: by, behavior: smooth });
    else window.scrollBy({ top: by, behavior: smooth });
  };
  // A start picked on the map: its row comes into view under the map.
  const pickSeen = useRef(-2);
  useEffect(() => {
    if (step !== "start") return;
    // Not on the page's first draw: then the list starts at the top.
    const first = pickSeen.current === -2 || pickSeen.current === -1;
    pickSeen.current = picked[mode];
    if (first) return;
    const row = bodyRef.current?.querySelector<HTMLElement>(`[data-cr-row="${picked[mode]}"]`);
    if (!row) return;
    const box = row.getBoundingClientRect();
    const foot = footRef.current?.getBoundingClientRect().top ?? window.innerHeight;
    if (box.bottom > foot || box.top < 0) row.scrollIntoView({ block: "center", behavior: "smooth" });
    // Only when the pick changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked[mode]]);

  const allStarts = starts[mode].map((s, i) => [s, i] as const);
  // The three nearest, plus the picked one if it is further (Peter, 24 Dec 2026), then "show more" for all of them.
  const shownStarts = new Set(moreStarts ? allStarts.map(([, i]) => i) : allStarts.filter(([, i]) => i < 3 || i === picked[mode]).map(([, i]) => i));
  const hiddenStarts = starts[mode].length - shownStarts.size;
  const startIcon = (m: Mode, size: number) => (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-full text-white" style={{ background: m === "bus" ? BUS_GREEN : CAR_BLUE, width: size, height: size }}>
      <Picto svg={m === "bus" ? UI_ICON.bus : UI_ICON.car} size={Math.round(size * 0.6)} />
    </span>
  );
  // The picked start in detail, then the trip's own routes from there (Peter, 23 Dec 2026: the step looked empty).
  // The picked start: "card" = its own box (Prehľad), "inline" = info inside the start step's card, "ready" = the
  // trip's ready routes from there, shown apart under that card (Peter 23 Dec 2026: choices look like choices, info like info).
  const startInfo = (s: Start, part: "card" | "inline" | "ready") => {
    if (!planner) return null;
    const [lon, lat] = planner.toLonLat(s.x, s.y);
    const at = { lat, lon };
    const ele = planner.d.nodes[planner.nearest(s.x, s.y)]?.[2];
    const ready = routes.filter((r) => {
      if (mode === "car" ? !r.car : !r.bus) return false;
      const [rx, ry] = planner.toXY(r.at.lat, r.at.lon);
      return Math.hypot(rx - s.x, ry - s.y) <= READY_NEAR_M;
    });
    // Missing fee data never reads as free.
    const fee = mode === "car" ? (s.fee === "yes" ? t("platené") : s.fee === "no" ? t("zadarmo") : t("poplatok neuvádzajú")) : null;
    const rows: [string, string][] = [
      ...(s.min !== null ? [[t("Pešo do cieľa"), formatDuration(s.min)] as [string, string]] : []),
      ...(mode === "car" && s.cap ? [[t("Miesta"), String(s.cap)] as [string, string]] : []),
      ...(fee ? [[t("Poplatok"), s.fee === "yes" ? t("platené") : s.fee === "no" ? t("zadarmo") : t("neuvádzajú")] as [string, string]] : []),
      ...(ele !== undefined && Number.isFinite(ele) ? [[t("Výška"), t("{m} m n. m.", { m: Math.round(ele) })] as [string, string]] : []),
      ...(mode === "bus" && s.tram ? [[t("Električka"), t("áno")] as [string, string]] : []),
    ];
    const facts = [
      s.min !== null ? t("{t} pešo do cieľa", { t: formatDuration(s.min) }) : null,
      mode === "car" && s.cap ? spacesWord(s.cap, t) : null,
      fee,
      ele !== undefined && Number.isFinite(ele) ? t("{m} m n. m.", { m: Math.round(ele) }) : null,
      mode === "bus" && s.tram ? t("aj električka") : null,
    ].filter(Boolean);
    const links: [string, string][] =
      mode === "car"
        ? [["Apple Maps", `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=d`], ["Google Maps", googleMapsUrl(at)], ["Mapy.com", mapyUrl(at, null)]]
        : [["Apple Maps", appleTransitUrl(at, null)], ["Google Maps", googleTransitUrl(at, null)]];
    if (part === "ready") {
      if (!ready.length) return null;
      return (
          <section aria-label={t("Hotové trasy odtiaľto")} className="flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)]">
            <div className="px-3.5 pt-3 pb-2">
              <h2 className="text-[15px] font-extrabold">{t("Hotové trasy odtiaľto")}</h2>
              <p className="text-xs text-[var(--muted)]">{t("Nechce sa vám kresliť? Tieto sme pripravili my.")}</p>
            </div>
            <ul className="flex flex-col divide-y divide-[var(--border)] border-t border-[var(--border)]">
              {ready.map((r) => (
                <li key={r.slug}>
                  <LangLink href={`/trasa/${r.slug}`} className="flex min-h-14 items-center gap-2.5 px-3.5 py-2 hover:bg-[var(--segment-bg)]">
                    <span className="flex min-w-0 flex-1 flex-col leading-snug">
                      <span className="text-[15px] font-bold break-words">{r.label ? routeNameIn(lang, r.label) : r.start}</span>
                      <span className="text-[13px] text-[var(--muted)]">
                        {km(r.m, lang)} km · ↑ {r.up} m · {r.loop ? t("okruh") : t("tam a späť")}
                      </span>
                    </span>
                    <span className="font-data shrink-0 text-[16px]">{formatDuration(r.min)}</span>
                    <span aria-hidden className="text-[var(--muted)]">›</span>
                  </LangLink>
                </li>
              ))}
            </ul>
          </section>
      );
    }
    if (part === "inline")
      return (
        <section aria-label={t("Vybraný štart")} className="flex flex-col gap-3 border-t border-[var(--border)] pt-3">
          <span className="text-xs font-bold tracking-wide text-[var(--muted)] uppercase">{mode === "car" ? t("Vybrané parkovisko") : t("Vybraná zastávka")}</span>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            {rows.map(([k, v]) => (
              <div key={k} className="flex flex-col">
                <dt className="text-xs text-[var(--muted)]">{k}</dt>
                <dd className="text-[15px] font-bold">{v}</dd>
              </div>
            ))}
          </dl>
          {/* Three (or two) equal buttons in a row under their label, like the calendar row (Peter, 23 Dec 2026). */}
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">{mode === "car" ? t("Navigovať autom") : t("Spojenie hľadať v")}</span>
            <div className={`grid gap-2 ${links.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
              {links.map(([label, href]) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="grid min-h-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-2 text-center text-sm font-bold text-[var(--accent)] hover:bg-[var(--accent-soft)]">
                  {label}
                </a>
              ))}
            </div>
          </div>
        </section>
      );
    return (
        <section aria-label={t("Vybraný štart")} className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] p-3.5">
          <div className="flex items-center gap-3">
            {startIcon(mode, 36)}
            <span className="flex min-w-0 flex-col">
              <span className="text-xs font-bold text-[var(--muted)]">{mode === "car" ? t("Vybrané parkovisko") : t("Vybraná zastávka")}</span>
              <span className="text-[17px] leading-tight font-extrabold break-words">{mode === "bus" ? s.name : parkName(s, t)}</span>
            </span>
          </div>
          <p className="text-[14px] font-semibold">{facts.join(" · ")}</p>
          {/* Three (or two) equal buttons in a row under their label, like the calendar row (Peter, 23 Dec 2026). */}
          <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
            <span className="text-sm font-semibold">{mode === "car" ? t("Navigovať autom") : t("Spojenie hľadať v")}</span>
            <div className={`grid gap-2 ${links.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
              {links.map(([label, href]) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="grid min-h-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-2 text-center text-sm font-bold text-[var(--accent)] hover:bg-[var(--accent-soft)]">
                  {label}
                </a>
              ))}
            </div>
          </div>
        </section>
    );
  };

  // What the overview tells besides the numbers (Peter, 23 Dec 2026: "too barren"): when you reach each point, what
  // else is right by the route (food, water, shelter, views), what you walk on, and how hard it is.
  // Picked places behind a closure in force (TANAP's winter closure...): the route stops short of them, and says so.
  const blocked = useMemo(
    () => (planner ? vias.filter((v) => v.pt !== undefined && planner.closedAt(planner.d.pts[v.pt].x, planner.d.pts[v.pt].y)).map((v) => planner.d.pts[v.pt!].n || t("bod na mape")) : []),
    [planner, vias, t],
  );
  const blockedNote = blocked.length > 0 && (
    <p role="note" className="rounded-lg border border-[#b3261e]/40 bg-[#b3261e]/5 px-3 py-2 text-sm leading-snug">
      <strong>{t("Za uzáverou: {names}.", { names: blocked.join(", ") })}</strong> {t("Uzavretými úsekmi trasa nevedie, preto tieto miesta v nej nie sú.")}
    </p>
  );
  const facts = useMemo(() => {
    if (step === "start" || !walk || !planner) return null;
    const L = walk.line;
    const cum = [0];
    for (let i = 1; i < L.length; i++) cum.push(cum[i - 1] + Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]));
    const total = cum[cum.length - 1] || 1;
    const along = (x: number, y: number) => {
      let bd = Infinity;
      let at = 0;
      for (let i = 0; i < L.length; i++) {
        const d = Math.hypot(L[i][0] - x, L[i][1] - y);
        if (d < bd) [bd, at] = [d, i];
      }
      return { d: cum[at], off: bd };
    };
    // Rough time at a distance: the walk's minutes spread over its length.
    const minAt = (d: number) => Math.round(((walk.min * d) / total) / 5) * 5;
    const picks = new Set(vias.map((v) => v.pt));
    const timeline = routeOrder.map((k, n) => {
      const v = vias[k];
      const p = v.pt !== undefined ? planner.d.pts[v.pt] : undefined;
      const [x, y] = p ? [p.x, p.y] : planner.d.nodes[v.node];
      const d = along(x, y).d;
      return { name: p ? p.n : t("Bod {n} na chodníku", { n: n + 1 }), k: p ? (KIND_COLOUR[p.k] ? p.k : "zaujimavost") : null, min: minAt(d), d };
    });
    const NEAR_KINDS = new Set(["jedlo", "pramen", "voda", "besiedka", "vyhliadka", "vrchol"]);
    const near = planner.d.pts
      .map((p, id) => ({ p, id }))
      .filter(({ p, id }) => !picks.has(id) && NEAR_KINDS.has(p.k) && p.n)
      .map(({ p }) => ({ p, ...along(p.x, p.y) }))
      .filter((x) => x.off <= 120)
      .sort((a, b) => (b.p.p ?? 0) - (a.p.p ?? 0))
      // At most 3 of a kind, so ten buffets by the top don't hide the spring.
      .filter((x, _, all) => all.filter((y) => y.p.k === x.p.k).indexOf(x) < 3)
      .slice(0, 8)
      .sort((a, b) => a.d - b.d);
    // What you walk on: paths, forest roads, roads (by the path map's classes).
    const by = [0, 0, 0];
    walk.uses.forEach((n, e) => {
      const c = planner.d.edges[e][3];
      by[c <= 1 ? 0 : c <= 3 ? 1 : 2] += planner.d.edges[e][2] * n;
    });
    const sum = by[0] + by[1] + by[2] || 1;
    const surface = by.map((m) => Math.round((m / sum) * 100));
    // The pipeline's rule for the trips' own difficulty (pipeline/trips.py), chains counting as hard.
    const difficulty: Difficulty = walk.min >= 360 || walk.up >= 1000 || walk.alpine > 0 ? "tazka" : walk.min <= 180 && walk.up <= 400 ? "lahka" : "stredna";
    // The marked stretches by distance along the walk, for the height picture's trail colours.
    const marks = walk.marked
      .map((r) => {
        const a = along(r.line[0][0], r.line[0][1]).d;
        const b = along(r.line[r.line.length - 1][0], r.line[r.line.length - 1][1]).d;
        return { from: Math.min(a, b), to: Math.max(a, b), colour: TRAIL_COLOURS[r.colour] as string };
      })
      .filter((m) => m.colour && m.to > m.from);
    return { timeline, near, surface, difficulty, marks };
  }, [step, walk, planner, vias, routeOrder, t]);

  // Step 3 (Peter, 23 Dec 2026): the finished route at a glance, its numbers, the way it climbs, the points in the
  // order you walk them, and how to get to the start.
  // Prehľad, laid out like the trip pages (Peter, 23 Dec 2026: "a bunch of cards" looked machine-made): one card with
  // what matters (time, numbers, how hard, the sun dial), the points as a plain timeline, the rest as quiet extras.
  const overview = () => {
    if (!walk || !start) return null;
    const down = walk.profile.reduce((a, [, z], k) => (k && walk.profile[k - 1][1] > z ? a + walk.profile[k - 1][1] - z : a), 0);
    const markedM = marked.reduce((a, k) => a + walk.trail[k], 0);
    const share = walk.len ? Math.round((markedM / walk.len) * 100) : 0;
    const numbers = [
      `${km(walk.len, lang)} km`,
      `↑ ${walk.up} m`,
      `↓ ${Math.round(down)} m`,
      ...(profile ? [t("najvyššie {m} m", { m: profile.hi })] : []),
      t("{p} % po značke", { p: share }),
    ];
    return (
      <>
        <section aria-label={t("Vaša trasa")} className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4">
          <div className="flex items-end justify-between gap-3">
            <div className="flex min-w-0 flex-col">
              <span className="font-data text-[34px] leading-none font-extrabold">{formatDuration(walk.min)}</span>
              <span className="mt-1 text-sm font-semibold text-[var(--muted)]">
                {closed ? t("okruh {from}", { from: startFrom }) : t("{from}, tam a späť", { from: startFrom })}
              </span>
            </div>
          </div>
          <p className="font-data text-[17px] leading-snug">{numbers.join(" · ")}</p>
          {facts && (
            <p className="text-[15px] leading-snug">
              {difficultyText(lang, facts.difficulty)} {t("S deťmi rátajte asi {t}.", { t: formatDuration(hikeMinutes(walk.min, true)) })}
              {walk.alpine > 0 && <strong> {t("Časť trasy je zaistená reťazami.")}</strong>}
              {walk.steps > 0 && ` ${t("Na trase sú schody alebo rebríky.")}`}
            </p>
          )}
          {blockedNote}
          {(marked.length > 0 || unmarked > 50) && (
            <div className="flex flex-wrap gap-1.5">
              {marked.map((k) => (
                <span key={k} className="rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: `${TRAIL_COLOURS[k]}22`, color: k === 4 ? "#6a5200" : (TRAIL_COLOURS[k] as string) }}>
                  {trailText(k, km(walk.trail[k], lang), t)}
                </span>
              ))}
              {unmarked > 50 && <span className="rounded-full bg-[var(--segment-bg)] px-2.5 py-1 text-xs font-bold">{t("neznačené {km} km", { km: km(unmarked, lang) })}</span>}
            </div>
          )}
          {facts && walk.profile.length > 1 && (
            <div className="-mx-4 -mb-4 overflow-hidden rounded-b-2xl border-t border-[var(--border)] pb-3">
              <HeightDial
                  profile={walk.profile}
                  len={walk.len}
                  min={walk.min}
                  marks={facts.marks}
                  points={facts.timeline.map((r) => ({ d: r.d, min: r.min, name: r.name }))}
                  ink={INK}
                />
            </div>
          )}
        </section>

        {facts && (
          <section aria-label={t("Cestou uvidíte")} className="flex flex-col gap-1 pt-2">
            <h2 className="text-lg font-extrabold">{t("Cestou")}</h2>
            <ol className="relative flex flex-col">
              <span aria-hidden className="absolute top-4 bottom-4 left-[75px] w-0.5" style={{ background: INK, opacity: 0.25 }} />
              <li className="relative flex min-h-10 items-center gap-3">
                <span className="font-data w-14 shrink-0 text-right text-[15px] text-[var(--muted)]">0 min</span>
                {startIcon(mode, 24)}
                <span className="min-w-0 flex-1 text-[15px] break-words">{startLabel}</span>
              </li>
              {facts.timeline.map((r, n) => (
                <li key={n} data-cr-row className="relative flex min-h-10 items-center gap-3">
                  <span className="font-data w-14 shrink-0 text-right text-[15px] text-[var(--muted)]">{formatDuration(r.min)}</span>
                  <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-extrabold text-white" style={{ background: INK }}>
                    {n + 1}
                  </span>
                  <span className="min-w-0 flex-1 text-[15px] font-bold break-words">
                    {r.name}
                    {r.k && <span className="font-normal text-[var(--muted)]"> · {kindName(r.k, t)}</span>}
                  </span>
                </li>
              ))}
              {closed && (
                <li className="relative flex min-h-10 items-center gap-3">
                  <span className="font-data w-14 shrink-0 text-right text-[15px] text-[var(--muted)]">{formatDuration(walk.min)}</span>
                  {startIcon(mode, 24)}
                  <span className="min-w-0 flex-1 text-[15px]">{mode === "bus" ? t("Späť na zastávke") : t("Späť pri aute")}</span>
                </li>
              )}
            </ol>
            <p className="text-xs text-[var(--muted)]">{t("Časy sú približné, od štartu, bez prestávok.")}</p>
          </section>
        )}

        {facts && facts.near.length > 0 && (
          <section aria-label={t("Hneď pri trase")} className="flex flex-col gap-1.5 pt-2">
            <h2 className="text-[15px] font-extrabold">{t("Hneď pri trase")}</h2>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[15px]">
              {facts.near.map(({ p, d }) => {
                const k = KIND_COLOUR[p.k] ? p.k : "zaujimavost";
                return (
                  <li key={`${p.x},${p.y}`} className="flex items-center gap-1.5">
                    <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: KIND_COLOUR[k] }} />
                    <span>
                      {p.n} <span className="text-[var(--muted)]">({t("po {km} km", { km: km(d, lang) })})</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {facts && (
          <p className="pt-1 text-[15px]">
            <span className="font-extrabold">{t("Po čom pôjdete")}:</span>{" "}
            {[
              facts.surface[0] ? t("chodníky {a} %", { a: facts.surface[0] }) : null,
              facts.surface[1] ? t("lesné cesty {b} %", { b: facts.surface[1] }) : null,
              facts.surface[2] ? t("cesty {c} %", { c: facts.surface[2] }) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        {startInfo(start, "card")}
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-[var(--muted)]">{saved ? t("Uložené v tomto zariadení.") : t("Náhľad: trasu zatiaľ ukladáme len v tomto zariadení.")}</p>
          {saved && savedAt >= 0 && (
            <button
              type="button"
              onClick={() => {
                if (!askDelete) return setAskDelete(true);
                removeSaved(savedAt);
                setAskDelete(false);
                setSaved(false);
                setSavedAt(-1);
                // Back to drawing, with the same points: a new try, or leave.
                setStep("route");
              }}
              onBlur={() => setAskDelete(false)}
              className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-bold ${askDelete ? "border-[#b3261e] bg-[#b3261e] text-white" : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)]"}`}
            >
              <UiIcon name="trash" size={16} />
              {askDelete ? t("Naozaj zmazať?") : t("Zmazať trasu")}
            </button>
          )}
        </div>
      </>
    );
  };

  const body = (
        <>
        <div key={step} ref={bodyRef} data-dir={dir} onPointerDownCapture={(e) => e.pointerType === "mouse" && step === "route" && !wide() && (setMapH(null), setSheetUp(true))} className="cr-step order-3 lg:order-none flex flex-1 flex-col gap-3 px-4 pt-3 pb-[calc(var(--cr-foot,84px)+24px)] [&>*]:shrink-0 lg:pb-0">
          <h1 className={`text-2xl font-extrabold ${step === "route" ? "max-lg:sr-only" : ""}`}>{step === "start" ? t("Odkiaľ pôjdete?") : step === "route" ? t("Kadiaľ pôjdete?") : t("Vaša trasa")}</h1>

          {shutText ? (
            <section role="note" className="flex flex-col gap-2 rounded-2xl border border-[#b3261e]/40 bg-[#b3261e]/5 p-4 text-[15px] leading-snug">
              <strong>{t("Vlastnú trasu tu momentálne nenaplánujete: chodníky sú uzavreté.")}</strong>
              {shutText.split("\n").map((r) => (
                <span key={r}>{r}</span>
              ))}
              <LangLink href={`/trasa/${slug}#krok-1`} className="font-bold text-[var(--accent)] underline">
                {t("Späť na trasy výletu")}
              </LangLink>
            </section>
          ) : step === "start" ? (
            <>
              {/* One card: how you go, the choices, then the picked one's facts; the ready routes sit apart under it. */}
              <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-3">
              <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--segment-bg)] p-1" role="radiogroup" aria-label={t("Ako sa tam dostanete")}>
                {(["car", "bus"] as Mode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => {
                      setMode(m);
                      setMoreStarts(false);
                      setSaved(false);
                    }}
                    className={`flex min-h-14 items-center justify-center gap-2 rounded-xl text-lg font-extrabold ${mode === m ? "bg-[var(--card-bg)] text-[var(--accent)] shadow" : "text-[var(--muted)]"}`}
                  >
                    <UiIcon name={m === "car" ? "car" : "bus"} size={22} />
                    {m === "car" ? t("Autom") : t("Autobusom")}
                  </button>
                ))}
              </div>
              <span className="text-xs font-bold tracking-wide text-[var(--muted)] uppercase">{mode === "car" ? t("Vyberte parkovisko") : t("Vyberte zastávku")}</span>
              <ul className="-mt-2 flex flex-col" role="radiogroup" aria-label={mode === "car" ? t("Vyberte parkovisko") : t("Vyberte zastávku")}>
                {/* The further starts roll out under "Zobraziť ďalšie" like every other folded list (Peter 26 Dec 2026: they
                    popped in). The gap above each row is inside the reveal, so a folded row leaves no space. */}
                {allStarts.map(([s, i]) => (
                  <Reveal as="li" key={`${mode}-${i}`} open={shownStarts.has(i)}>
                    <div data-cr-row={i} className="pt-2">
                    <button
                      type="button"
                      role="radio"
                      onClick={() => choose(mode, i)}
                      aria-checked={i === picked[mode]}
                      className={`flex min-h-14 w-full items-center gap-3 rounded-xl border-2 px-3 py-2 text-left transition-colors ${i === picked[mode] ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--border)] bg-[var(--card-bg)] hover:border-[var(--accent)]"}`}
                    >
                      {/* A radio circle: these are choices, unlike the facts under the list. */}
                      <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${i === picked[mode] ? "border-[var(--accent)]" : "border-[var(--muted)]"}`}>
                        {i === picked[mode] && <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent)]" />}
                      </span>
                      {startIcon(mode, 30)}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-[15px] font-bold break-words">{mode === "bus" ? s.name : parkName(s, t)}</span>
                        <span className="text-xs text-[var(--muted)]">
                          {s.min !== null ? t("{t} pešo do cieľa", { t: formatDuration(s.min) }) : t("{m} od cieľa", { m: `${km(s.far, lang)} km` })}
                          {mode === "car" && s.name && s.cap ? ` · ${spacesWord(s.cap, t)}` : ""}
                          {mode === "bus" && s.tram ? ` · ${t("aj električka")}` : ""}
                        </span>
                      </span>
                    </button>
                    </div>
                  </Reveal>
                ))}
                {!starts[mode].length && planner && <li className="rounded-xl border border-dashed border-[var(--border)] p-3 text-[15px]">{mode === "car" ? t("Pri tomto mieste sme nenašli parkovisko.") : t("Pri tomto mieste sme nenašli zastávku.")}</li>}
              </ul>
              <ShowMore kind={mode === "car" ? "parking" : "stops"} hidden={hiddenStarts} open={moreStarts && starts[mode].length > 3} onToggle={() => setMoreStarts(!moreStarts)} />
              {start && planner && startInfo(start, "inline")}
              </section>
              {start && planner && startInfo(start, "ready")}
            </>
          ) : step === "route" ? (
            <>
              {/* Design B (Peter picked it, 26 Dec 2026): on a phone this is a sheet over the map, always showing the time
                  and your points in their order; on a computer the same in one card. */}
              <div data-cr-sheet className="flex flex-col gap-3 lg:rounded-xl lg:border lg:border-[var(--border)] lg:bg-[var(--card-bg)] lg:p-4">
                {!walk && blockedNote}
                {walk && vias.length ? (
                  <>
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-data text-2xl font-extrabold">{formatDuration(walk.min)}</span>
                      <span className="text-sm text-[var(--muted)]">
                        {km(walk.len, lang)} km · ↑ {walk.up} m · {closed ? t("okruh") : t("tam a späť")}
                      </span>
                    </div>
                    {blockedNote}
                  </>
                ) : (
                  <p className="text-[15px] text-[var(--muted)]">{t("Zatiaľ žiadne body.")}</p>
                )}
                {vias.length > 0 && (
                  <section aria-label={t("Vaše body")}>
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <h2 className="text-[15px] font-extrabold">{t("Vaše body v poradí")}</h2>
                      {routeOrder.length > 1 &&
                        (inOrder ? (
                          <button type="button" onClick={() => setInOrder(false)} className="ml-auto min-h-8 text-[13px] font-bold text-[var(--accent)]">
                            {t("Zoradiť najkratšie")}
                          </button>
                        ) : (
                          <span className="ml-auto text-[13px] text-[var(--muted)]">{t("potiahnite ≡ a zmeníte poradie")}</span>
                        ))}
                    </div>
                    <ol className="mt-1">
                      {routeOrder.map((k, n) => {
                        const v = vias[k];
                        const p = v.pt !== undefined ? planner?.d.pts[v.pt] : undefined;
                        const dragging = drag?.n === n;
                        // The others slide apart to make room where the held point would land.
                        const to = drag ? Math.max(0, Math.min(routeOrder.length - 1, drag.n + Math.round(drag.dy / drag.h))) : n;
                        const shift = !drag || dragging ? 0 : drag.n < n && n <= to ? -drag.h : to <= n && n < drag.n ? drag.h : 0;
                        return (
                          <li
                            key={`${v.node}-${v.pt ?? ""}`}
                            data-cr-row
                            style={dragging ? { transform: `translateY(${drag.dy}px)` } : shift ? { transform: `translateY(${shift}px)` } : undefined}
                            className={`relative flex min-h-12 items-center gap-2 border-b border-[var(--border)] bg-[var(--background)] py-1 last:border-b-0 lg:bg-[var(--card-bg)] ${dragging ? "z-[2] rounded-lg shadow-lg" : drag ? "transition-transform duration-150" : ""}`}
                          >
                            {routeOrder.length > 1 && (
                              <button
                                type="button"
                                aria-label={t("Presunúť (šípky hore a dole)")}
                                onKeyDown={(e) => {
                                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                                    e.preventDefault();
                                    move(n, e.key === "ArrowUp" ? -1 : 1);
                                  }
                                }}
                                onPointerDown={(e) => {
                                  e.currentTarget.setPointerCapture(e.pointerId);
                                  const row = e.currentTarget.closest("li");
                                  setDrag({ n, y: e.clientY, h: row?.offsetHeight ?? 56, dy: 0 });
                                }}
                                onPointerMove={(e) => {
                                  if (drag?.n === n) setDrag({ ...drag, dy: e.clientY - drag.y });
                                }}
                                onPointerUp={() => {
                                  if (drag?.n !== n) return;
                                  const to = Math.max(0, Math.min(routeOrder.length - 1, n + Math.round(drag.dy / drag.h)));
                                  setDrag(null);
                                  if (to !== n) moveTo(n, to);
                                }}
                                onPointerCancel={() => setDrag(null)}
                                className="grid h-11 w-9 shrink-0 cursor-grab touch-none place-items-center text-[var(--muted)] active:cursor-grabbing"
                              >
                                <span aria-hidden className="flex w-4 flex-col gap-[3px]">
                                  <span className="h-[2px] rounded bg-current" />
                                  <span className="h-[2px] rounded bg-current" />
                                  <span className="h-[2px] rounded bg-current" />
                                </span>
                              </button>
                            )}
                            <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-extrabold text-white" style={{ background: INK }}>
                              {n + 1}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="text-[15px] font-bold break-words">{p ? p.n : t("Bod {n} na chodníku", { n: n + 1 })}</span>
                              {p && <span className="text-xs text-[var(--muted)]">{kindName(KIND_COLOUR[p.k] ? p.k : "zaujimavost", t)}</span>}
                            </span>
                            <button type="button" onClick={() => change(vias.filter((_, j) => j !== k))} aria-label={t("Odobrať")} className="grid h-11 w-11 shrink-0 place-items-center text-[var(--muted)]">
                              <UiIcon name="close" size={18} />
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={addOpen}
                    onClick={() => setAddOpen(!addOpen)}
                    className={`min-h-11 flex-1 rounded-xl px-4 text-[15px] font-bold ${addOpen ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "border border-[var(--accent)] text-[var(--accent)]"}`}
                  >
                    {addOpen ? t("Zavrieť zoznam miest") : `+ ${t("Pridať miesto")}`}
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={closed}
                    aria-label={mode === "bus" ? t("Okruh späť na zastávku") : t("Okruh späť k autu")}
                    onClick={() => change(vias, !closed)}
                    className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-[15px] font-bold"
                  >
                    {t("Okruh")}
                    <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${closed ? "bg-[var(--accent)]" : "bg-[var(--border)]"}`}>
                      <span className={`absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow transition-[left] ${closed ? "left-[23px]" : "left-[3px]"}`} />
                    </span>
                  </button>
                </div>
                {saved && <p className="text-sm font-bold text-[var(--accent)]">{t("Uložené v tomto zariadení")}</p>}
              </div>
              {addOpen && (
              <section className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-4 py-3" aria-label={t("Miesta v okolí")}>
                <h2 className="text-[15px] font-extrabold">{t("Miesta v okolí")}</h2>
                <label className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3">
                  <UiIcon name="search" size={18} className="text-[var(--muted)]" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("Hľadať, napr. bufet, prameň")}
                    className="min-w-0 flex-1 bg-transparent py-2 text-[16px] outline-none"
                  />
                </label>
                <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label={t("Druh miesta")}>
                  {["", ...kinds].map((k) => (
                    <button
                      key={k || "all"}
                      type="button"
                      aria-pressed={kindFilter === k}
                      onClick={() => setKindFilter(k)}
                      className={`flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-bold ${kindFilter === k ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]" : "border-[var(--border)] bg-[var(--background)]"}`}
                    >
                      {k && (
                        <span aria-hidden className="grid h-5 w-5 place-items-center rounded-full text-white" style={{ background: KIND_COLOUR[k] }}>
                          <Picto svg={KIND_PICTO[k] ?? KIND_PICTO.zaujimavost} size={11} />
                        </span>
                      )}
                      {k ? kindName(k, t) : t("Všetko")}
                    </button>
                  ))}
                </div>
                <ul className="-mx-4 flex flex-col">
                  {/* Past the first six the places roll out like every other folded list (Peter 26 Dec 2026). */}
                  {places.map(({ id, p, d, tip }, n) => {
                    const on = vias.some((v) => v.pt === id);
                    const k = KIND_COLOUR[p.k] ? p.k : "zaujimavost";
                    return (
                      <Reveal as="li" key={id} open={morePlaces || n < 6}>
                        <div data-cr-row className="flex min-h-14 border-t border-[var(--border)] items-center gap-2 py-1.5 pr-2 pl-4">
                          <button type="button" onClick={() => showPlace(id)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={t("Ukázať na mape: {name}", { name: p.n })}>
                            <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-white text-white shadow" style={{ background: KIND_COLOUR[k] }}>
                              <Picto svg={KIND_PICTO[k] ?? KIND_PICTO.zaujimavost} size={14} />
                            </span>
                            <span className="flex min-w-0 flex-col">
                              <span className="text-[15px] font-bold break-words">{p.n}</span>
                              {tip && (
                                <span className="text-xs font-bold text-[var(--accent)]">{tip === "food" ? t("Tip: na prestávku, hneď pri trase") : t("Tip: obľúbené miesto pri trase")}</span>
                              )}
                              <span className="text-xs text-[var(--muted)]">
                                {kindName(k, t)} · {walk ? (d < 60 ? t("na trase") : t("{m} od trasy", { m: dist(d, lang) })) : t("{m} od štartu", { m: dist(d, lang) })}
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => togglePlace(id)}
                            aria-pressed={on}
                            className={`min-h-10 shrink-0 rounded-full px-3.5 text-sm font-bold ${on ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "border border-[var(--accent)] text-[var(--accent)]"}`}
                          >
                            {on ? `✓ ${t("Pridané")}` : `+ ${t("Pridať")}`}
                          </button>
                        </div>
                      </Reveal>
                    );
                  })}
                  {!places.length && <li className="border-t border-[var(--border)] px-4 py-3 text-[15px] text-[var(--muted)]">{t("Nič sa nenašlo.")}</li>}
                </ul>
                <ShowMore kind="places" hidden={morePlaces ? 0 : Math.max(0, places.length - 6)} open={morePlaces && places.length > 6} onToggle={() => setMorePlaces(!morePlaces)} />
              </section>
              )}
            </>
          ) : (
            overview()
          )}

        </div>
          {/* Späť and Ďalej always in reach: fixed at the bottom on a phone, at the foot of the column on a computer.
              Outside the sliding step (Peter, 24 Dec 2026): inside it, the slide's transform pinned the bar to the step,
              so on a phone it sat at the end of the list and the "more below" pill only showed there. */}
          <div ref={footRef} className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--background)] px-4 pt-2.5 pb-[max(12px,calc(env(safe-area-inset-bottom)-10px))] lg:sticky lg:inset-x-auto lg:bottom-0 lg:mt-auto lg:px-4 lg:pb-3">
            <div className={`pointer-events-none absolute inset-x-0 bottom-full flex h-14 items-end justify-center bg-gradient-to-t from-[var(--background)] to-transparent pb-2 transition-opacity duration-300 ${more !== false && !mapOpen ? "opacity-100" : "opacity-0"}`}>
              <button
                type="button"
                tabIndex={more !== false ? 0 : -1}
                aria-hidden={more === false}
                onClick={scrollOn}
                className={`flex h-9 cursor-pointer items-center gap-1 rounded-full bg-[var(--accent)] pr-3 pl-4 text-[14px] font-bold text-[var(--accent-contrast)] shadow-[0_3px_10px_rgba(0,0,0,.45)] ${more !== false && !mapOpen ? "pointer-events-auto" : ""}`}
              >
                {step === "done" ? t("Viac nižšie") : moreLabel(more || 0, t)}
                <span className="scroll-hint rotate-90">
                  <UiIcon name="chev" size={15} />
                </span>
              </button>
            </div>
            <div className="flex gap-2">
              {step === "start" ? (
                <LangLink href={`/trasa/${slug}`} className="grid min-h-[52px] w-[104px] shrink-0 place-items-center rounded-xl border border-[var(--border)] bg-[var(--card-bg)] text-[15px] font-bold">
                  ‹ {t("Späť")}
                </LangLink>
              ) : (
                <button type="button" onClick={() => setStep(step === "done" ? "route" : "start")} className="min-h-[52px] w-[104px] shrink-0 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] text-[15px] font-bold">
                  ‹ {t("Späť")}
                </button>
              )}
              {step === "start" ? (
                <button
                  type="button"
                  disabled={!start || !!shutText}
                  onClick={() => setStep("route")}
                  className="flex min-h-[52px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-base font-extrabold text-[var(--accent-contrast)] disabled:opacity-40"
                >
                  <span className="truncate">{t("Ďalej: 2. Trasa")}</span>
                  <UiIcon name="chev" size={16} />
                </button>
              ) : step === "route" ? (
                <button
                  type="button"
                  onClick={() => {
                    save();
                    setStep("done");
                  }}
                  disabled={!walk || !vias.length || !!shutText}
                  className="flex min-h-[52px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-base font-extrabold text-[var(--accent-contrast)] disabled:opacity-40"
                >
                  <span className="truncate">{t("Uložiť: 3. Prehľad")}</span>
                  <UiIcon name="chev" size={16} />
                </button>
              ) : (
                <LangLink
                  href={`/trasa/${slug}#krok-2`}
                  onClick={() => savedAt >= 0 && setActiveCustom(slug, savedAt)}
                  className="flex min-h-[52px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-base font-extrabold text-[var(--accent-contrast)]"
                >
                  <span className="truncate">{t("Naplánovať deň")}</span>
                  <UiIcon name="chev" size={16} />
                </LangLink>
              )}
            </div>
          </div>
        </>
  );
  // A step's card head on a computer, like the trip plan's steps: number (a tick when done), name, what was picked.
  return (
    <div
      data-custom-route
      className="flex flex-col overflow-x-clip lg:h-dvh lg:flex-row lg:overflow-hidden lg:bg-[var(--page-sunk)] [&_a]:cursor-pointer [&_button:not(:disabled)]:cursor-pointer [&_button:disabled]:cursor-not-allowed"
    >
      {/* On a computer the trip's step pages (Peter, 23 Dec 2026): one step at a time in the plan's column on the left
          that scrolls by itself, the map edge to edge on the right. On a phone the column melts away (display: contents)
          and its parts stack round the map by their order. */}
      <div ref={colRef} role="main" className="contents lg:order-1 lg:flex lg:w-[var(--plan-col-w,500px)] lg:shrink-0 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-y-contain lg:border-r lg:border-[var(--border)] lg:bg-[var(--background)]">
      {/* Step bar, like the trip's phone steps (7A): names on a line that fills as you go, the current step a wide pill. */}
      <header ref={headRef} className="order-1 sticky top-[var(--topbar,0px)] z-20 border-b border-[var(--border)] bg-[var(--background)] px-3 pt-[calc(env(safe-area-inset-top)+8px)] pb-2.5 lg:order-none lg:top-0">
        {/* Like the trip's step pages (desktop and phone alike, Peter 23 Dec 2026): a round button back to the trip, its name beside it. */}
        <div className="flex items-center gap-2.5">
          <LangLink
            // Back to the route step where "+ Vlastná trasa" was (Peter 23 Dec 2026), not the next step.
            href={`/trasa/${slug}#krok-1`}
            aria-label={name}
            title={name}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--card-bg)]"
          >
            <UiIcon name="back" size={18} />
          </LangLink>
          <div className="flex min-h-11 min-w-0 flex-col justify-center">
            <span className="truncate text-[17px] leading-tight font-extrabold">{name}</span>
            <span className="text-[12.5px] leading-tight font-semibold text-[var(--muted)]">{t("Vlastná trasa")}</span>
          </div>
        </div>
        <ol className="mt-2 flex items-start" aria-label={t("Kroky")}>
          {([["start", t("Štart")], ["route", t("Trasa")], ["done", t("Prehľad")]] as const).map(([id, label], k) => {
            const on = step === id;
            const done = k < STEPS.indexOf(step);
            return (
              <li key={id} className="flex flex-1 flex-col items-center gap-1">
                <div className="relative flex w-full justify-center">
                  {k < 2 && <span aria-hidden className={`absolute top-1/2 left-1/2 h-[3px] w-full -translate-y-1/2 rounded-full transition-colors duration-300 ${k < STEPS.indexOf(step) ? "bg-[var(--accent)]" : "bg-[var(--border)]"}`} />}
                  <button
                    type="button"
                    disabled={(id === "route" && !start) || (id === "done" && (!walk || !vias.length))}
                    onClick={() => setStep(id)}
                    aria-current={on ? "step" : undefined}
                    className={`relative z-[1] grid h-8 place-items-center rounded-full text-sm font-extrabold transition-[width,background-color] duration-300 ${on ? "w-12 bg-[var(--accent)] text-[var(--accent-contrast)]" : done ? "w-8 bg-[var(--accent)] text-[var(--accent-contrast)]" : "w-8 bg-[var(--segment-bg)] text-[var(--muted)]"}`}
                  >
                    {done ? <UiIcon name="check" size={16} /> : k + 1}
                  </button>
                </div>
                <span className={`text-xs font-bold ${on ? "text-[var(--foreground)]" : "text-[var(--muted)]"}`}>{label}</span>
              </li>
            );
          })}
        </ol>
      </header>

      {body}
      </div>

      {/* The map: held under the step bar on a phone (0.6 of the width), the whole right side on a computer. */}
      <div
        data-cr-map
        data-static={step === "done" ? "" : undefined}
        className={`order-2 ${step === "done" ? "relative" : "sticky"} z-10 flex flex-col ${step === "route" ? "" : "border-b border-[var(--border)]"} bg-[var(--background)] lg:relative lg:top-auto! lg:flex-1 lg:border-0`}
        style={step === "done" ? undefined : { top: `calc(var(--topbar, 0px) + ${headH}px)` }}
      >
        <div
          onPointerDownCapture={step === "done" ? undefined : growMap}
          inert={step === "done"}
          className={`relative overflow-hidden ${step === "route" ? "" : "h-[min(max(220px,min(60vw,340px)),max(120px,36svh))]"} bg-[var(--segment-bg)] lg:h-auto! lg:min-h-0 lg:flex-1 transition-[height] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]`}
          // On the drawing step the map gives up a row's height for each of the first three points, so the list in the
          // sheet stays in sight (Peter, 26 Dec 2026: the points must show without a tap).
          style={mapOpen ? { height: `${mapH}px` } : step === "route" ? { height: sheetUp ? "max(140px, 24svh)" : `max(160px, min(520px, calc(50svh - ${52 * Math.min(vias.length, 3)}px)))` } : undefined}
        >
        <div ref={boxRef} className="h-full w-full" />
        {!planner && !failed && <p className="absolute inset-0 grid place-items-center text-sm text-[var(--muted)]">{t("Načítavam mapu chodníkov…")}</p>}
        {failed && <p className="absolute inset-0 grid place-items-center p-4 text-center text-sm">{t("Mapu chodníkov sa nepodarilo načítať.")}</p>}
        {planner && step === "route" && vias.length < 2 && (
          <p className="pointer-events-none absolute top-2 left-2 right-16 w-fit rounded-xl bg-[rgba(15,23,42,0.82)] px-3 py-2 text-[13px] font-semibold text-white lg:top-[84px] lg:left-3">
            {t("Ťuknite na mape na miesto alebo na chodník.")}
          </p>
        )}
        {planner && step === "route" && (
          <div className="absolute top-2 right-2 flex flex-col gap-2 lg:top-[84px] lg:right-3">
            <button type="button" onClick={undo} disabled={!hist.length} aria-label={t("Krok späť")} className="grid h-11 w-11 place-items-center rounded-full border border-[var(--border)] bg-[var(--card-bg)] text-[var(--foreground)] shadow disabled:opacity-40">
              <UiIcon name="undo" size={20} />
            </button>
            <button type="button" onClick={() => change([])} disabled={!vias.length} aria-label={t("Vymazať trasu")} className="grid h-11 w-11 place-items-center rounded-full border border-[var(--border)] bg-[var(--card-bg)] text-[var(--foreground)] shadow disabled:opacity-40">
              <UiIcon name="trash" size={20} />
            </button>
          </div>
        )}
        </div>
        {/* The pull tab, as on the trip's phone steps: drag the map bigger or smaller; let go past a quarter of the way and
            it snaps; a tap flips it. */}
        <button
          type="button"
          data-cr-tab
          aria-label={t("Zväčšiť alebo zmenšiť mapu")}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const now = boxRef.current?.parentElement?.offsetHeight ?? mapBase();
            tabDrag.current = { y: e.clientY, from: now, moved: false };
            preSize();
          }}
          onPointerMove={(e) => {
            const d = tabDrag.current;
            if (!d) return;
            const dy = e.clientY - d.y;
            if (Math.abs(dy) > 4) d.moved = true;
            if (d.moved) {
              const lo = step === "route" ? sheetLow() : mapBase();
              d.want = Math.max(lo, Math.min(mapMax(), d.from + dy));
              // Straight onto the box, once a frame, with no React render and no map redraw while the finger moves
              // (Peter, 26 Dec 2026: the tab felt like 2 fps). The map catches up once, when the finger lets go.
              if (!d.frame)
                d.frame = requestAnimationFrame(() => {
                  d.frame = 0;
                  const box = boxRef.current?.parentElement;
                  if (box && d.want !== undefined) {
                    box.style.transition = "none";
                    box.style.height = `${d.want}px`;
                  }
                });
            }
          }}
          onPointerUp={() => {
            const d = tabDrag.current;
            tabDrag.current = null;
            if (d?.frame) cancelAnimationFrame(d.frame);
            if (!d) return;
            const base = mapBase();
            const hi = mapMax();
            const lo = step === "route" ? sheetLow() : base;
            const now = d.want ?? mapH ?? d.from;
            // Snap to the resting height nearest to where the finger let go (sheet up, resting, map big). A tap flips
            // between resting and big, or brings the sheet down from up.
            const rests = step === "route" ? [lo, base, hi] : [base, hi];
            const pick = !d.moved
              ? d.from > base + 4 ? base : d.from < base - 4 ? base : hi
              : rests.reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a));
            const box = boxRef.current?.parentElement;
            if (box) {
              box.style.transition = "";
              box.style.height = `${pick}px`;
            }
            if (!d.moved || Math.abs((box?.offsetHeight ?? pick) - pick) < 2) settleMap();
            else window.setTimeout(() => resizeHold.current && settleMap(), 450);
            setSheetUp(step === "route" && pick === lo && lo < base);
            setMapH(pick === hi && hi > base ? hi : null);
          }}
          onPointerCancel={() => {
            tabDrag.current = null;
            const box = boxRef.current?.parentElement;
            if (box) box.style.transition = "";
            setMapH(null);
            settleMap();
          }}
          className={`flex w-full cursor-grab touch-none flex-col items-stretch gap-1.5 bg-[var(--background)] px-4 pt-3 pb-3 select-none lg:hidden ${step === "route" ? "relative z-[2] -mt-4 rounded-t-[20px] shadow-[0_-6px_16px_rgba(0,0,0,0.10)]" : ""}`}
        >
          <span aria-hidden className="h-[5px] w-11 self-center rounded-full bg-[var(--muted)] opacity-60" />
          {mapOpen && (
            <span className="flex items-baseline justify-between gap-2.5">
              <b className="text-[17px] font-extrabold">{step === "start" ? t("Odkiaľ pôjdete?") : step === "route" ? t("Kadiaľ pôjdete?") : t("Vaša trasa")}</b>
              <span className="text-[13px] font-bold whitespace-nowrap text-[var(--accent)]">{t("Potiahnite hore")} ⌃</span>
            </span>
          )}
        </button>
      </div>

    </div>
  );
}
