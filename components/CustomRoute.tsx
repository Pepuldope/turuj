"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, MapMouseEvent } from "maplibre-gl";
import { PathPlanner, type PathData, type Walk } from "@/lib/customRoute";
import { MAP_STYLE_URL, MARKING_COLOR, mapPixelRatio } from "@/lib/mapLayers";
import { keepMapSharp } from "@/lib/mapSharp";
import { mapLocale } from "@/lib/mapLocale";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { formatDuration } from "@/lib/format";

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
}

interface Via {
  node: number;
  /** A place from the path file (absent for a tap on a path). */
  pt?: number;
}

// Purple: unlike blue (the site's own links and car parks) and the trail sign colours (red, blue, green, yellow).
const PURPLE = "#7b3fb0";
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
const CAR_BLUE = "#1f5fbf";
const BUS_GREEN = "#2f8f5b";
/** Lesser-known places show once a place within this many metres is picked. */
const NEAR_M = 450;
/** Starts offered in the first step: this far from the goal at most. */
const START_MAX_M = 2500;
const SAVED_KEY = "turuj-custom-routes";

const km = (m: number, lang: string) => (Math.round(m / 100) / 10).toLocaleString(lang === "en" ? "en-GB" : "sk-SK");
type T = (s: string, v?: Record<string, string | number>) => string;

/** Written out in full so each line has its English twin in lib/en.ts. */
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

function parkName(s: Start, t: T): string {
  if (s.name) return s.name;
  return s.cap ? t("Parkovisko · {n} miest", { n: s.cap }) : t("Parkovisko");
}

/**
 * "Vlastná trasa" (Peter, 22 Dec 2026). Step 1: car or bus, and where to start (every public car park or stop round
 * the goal). Step 2: tap places (or any path) on the map; the phone makes a clean loop through them
 * (lib/customRoute.ts). Only which places are picked matters, never the order.
 */
export function CustomRoute({
  slug,
  name,
  file,
  goal,
  suggested,
}: {
  slug: string;
  name: string;
  file: string;
  goal: { lat: number; lon: number };
  suggested: { lat: number; lon: number } | null;
}) {
  const t = useT();
  const lang = useLang();
  const [planner, setPlanner] = useState<PathPlanner | null>(null);
  const [failed, setFailed] = useState(false);
  const [step, setStep] = useState<"start" | "route">("start");
  const [mode, setMode] = useState<Mode>("car");
  const [pick, setPick] = useState<Record<Mode, number>>({ car: -1, bus: -1 });
  const [vias, setVias] = useState<Via[]>([]);
  const [hist, setHist] = useState<{ vias: Via[]; closed: boolean }[]>([]);
  const [closed, setClosed] = useState(true);
  const [saved, setSaved] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/data/paths/${file}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: PathData) => {
        if (live) setPlanner(new PathPlanner(d));
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [file]);

  const goalXY = useMemo(() => (planner ? planner.toXY(goal.lat, goal.lon) : ([0, 0] as [number, number])), [planner, goal.lat, goal.lon]);

  // Every car park and stop round the goal, nearest first.
  const starts = useMemo(() => {
    const out: Record<Mode, Start[]> = { car: [], bus: [] };
    if (!planner) return out;
    const [gx, gy] = goalXY;
    for (const p of planner.d.parks ?? []) out.car.push({ name: p.n, x: p.x, y: p.y, cap: p.cap, tram: false, far: Math.hypot(p.x - gx, p.y - gy) });
    for (const s of planner.d.stops ?? []) out.bus.push({ name: s.n, x: s.x, y: s.y, cap: null, tram: s.tram, far: Math.hypot(s.x - gx, s.y - gy) });
    for (const m of ["car", "bus"] as Mode[]) out[m] = out[m].filter((s) => s.far <= START_MAX_M).sort((a, b) => a.far - b.far);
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
  const startNode = useMemo(() => (planner && start ? planner.nearest(start.x, start.y) : -1), [planner, start]);

  const walk: Walk | null = useMemo(() => {
    if (!planner || startNode < 0 || !vias.length) return null;
    planner.setPark(startNode);
    const nodes = vias.map((v) => v.node);
    return closed ? planner.loop(nodes) : planner.oneWay(nodes);
  }, [planner, startNode, vias, closed]);

  const change = useCallback(
    (next: Via[], nextClosed = closed) => {
      setHist((h) => [...h, { vias, closed }]);
      setVias(next);
      setClosed(nextClosed);
      setSaved(false);
    },
    [vias, closed],
  );

  const choose = (m: Mode, i: number) => {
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
    const place = m.queryRenderedFeatures(box, { layers: ["cr-pt"] })[0];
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
        locale: mapLocale(lang),
        bounds: [planner.toLonLat(gx - 1500, gy + 1500), planner.toLonLat(gx + 1500, gy - 1500)],
        fitBoundsOptions: { padding: 16 },
      });
      keepMapSharp(m);
      m.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-right");
      m.on("load", () => {
        if (!m) return;
        const empty = { type: "FeatureCollection" as const, features: [] };
        for (const id of ["cr-route", "cr-marked", "cr-vias", "cr-starts", "cr-goal"]) m.addSource(id, { type: "geojson", data: empty });
        // Places merge into "N+" bubbles when zoomed out (Peter, 22 Dec: bigger dots, grouped when far).
        m.addSource("cr-pts", { type: "geojson", data: empty, cluster: true, clusterRadius: 34, clusterMaxZoom: 15 });
        m.addLayer({ id: "cr-route-case", type: "line", source: "cr-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 9 } });
        m.addLayer({ id: "cr-route", type: "line", source: "cr-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": PURPLE, "line-width": 5 } });
        // Where the route follows a marked trail, the sign: white with the trail's colour, as painted on the trees.
        m.addLayer({ id: "cr-marked-white", type: "line", source: "cr-marked", layout: { "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 3.6 } });
        m.addLayer({ id: "cr-marked", type: "line", source: "cr-marked", layout: { "line-join": "round" }, paint: { "line-color": ["get", "c"], "line-width": 1.8 } });
        m.addLayer({
          id: "cr-group",
          type: "circle",
          source: "cr-pts",
          filter: ["has", "point_count"],
          paint: { "circle-color": "#ffffff", "circle-radius": 15, "circle-stroke-color": "#4a5a4f", "circle-stroke-width": 2 },
        });
        m.addLayer({
          id: "cr-group-n",
          type: "symbol",
          source: "cr-pts",
          filter: ["has", "point_count"],
          layout: { "text-field": ["concat", ["to-string", ["get", "point_count"]], "+"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true },
          paint: { "text-color": "#17251c" },
        });
        m.addLayer({
          id: "cr-pt",
          type: "circle",
          source: "cr-pts",
          filter: ["!", ["has", "point_count"]],
          paint: { "circle-color": ["get", "c"], "circle-radius": ["case", ["==", ["get", "m"], 1], 9, 7], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 },
        });
        m.addLayer({
          id: "cr-pt-label",
          type: "symbol",
          source: "cr-pts",
          filter: ["all", ["!", ["has", "point_count"]], ["==", ["get", "m"], 1]],
          layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.2], "text-anchor": "top", "text-optional": true },
          paint: { "text-color": "#17251c", "text-halo-color": "#ffffff", "text-halo-width": 1.6 },
        });
        m.addLayer({ id: "cr-goal", type: "circle", source: "cr-goal", paint: { "circle-color": "#17251c", "circle-radius": 7, "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 } });
        m.addLayer({
          id: "cr-goal-n",
          type: "symbol",
          source: "cr-goal",
          layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 13, "text-offset": [0, 1.2], "text-anchor": "top" },
          paint: { "text-color": "#17251c", "text-halo-color": "#ffffff", "text-halo-width": 1.8 },
        });
        m.addLayer({
          id: "cr-start",
          type: "circle",
          source: "cr-starts",
          paint: {
            "circle-color": ["case", ["==", ["get", "bus"], 1], BUS_GREEN, CAR_BLUE],
            "circle-opacity": ["case", ["==", ["get", "on"], 1], 1, 0.72],
            "circle-radius": ["case", ["==", ["get", "on"], 1], 14, 10],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": ["case", ["==", ["get", "on"], 1], 3.5, 2],
          },
        });
        m.addLayer({
          id: "cr-start-p",
          type: "symbol",
          source: "cr-starts",
          layout: { "text-field": ["case", ["==", ["get", "bus"], 1], "B", "P"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true },
          paint: { "text-color": "#ffffff" },
        });
        m.addLayer({ id: "cr-via", type: "circle", source: "cr-vias", paint: { "circle-color": PURPLE, "circle-radius": 12, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
        m.addLayer({
          id: "cr-via-n",
          type: "symbol",
          source: "cr-vias",
          layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true },
          paint: { "text-color": "#ffffff" },
        });
        m.on("click", (e) => tapRef.current(e));
        for (const l of ["cr-pt", "cr-via", "cr-start", "cr-group"]) {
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
    const onRoute = step === "route";
    set("cr-goal", [{ type: "Feature", properties: { n: name }, geometry: { type: "Point", coordinates: [goal.lon, goal.lat] } }]);
    set("cr-route", onRoute && walk ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: walk.line.map(([x, y]) => ll(x, y)) } }] : []);
    set(
      "cr-marked",
      onRoute && walk
        ? walk.marked.map((r) => ({ type: "Feature", properties: { c: TRAIL_COLOURS[r.colour] }, geometry: { type: "LineString", coordinates: r.line.map(([x, y]) => ll(x, y)) } }))
        : [],
    );
    const pickedPts = new Set(vias.map((v) => v.pt).filter((v): v is number => v !== undefined));
    const anchors = [...pickedPts].map((i) => planner.d.pts[i]);
    set(
      "cr-pts",
      !onRoute
        ? []
        : planner.d.pts
            .map((p, id) => ({ p, id }))
            .filter(({ p, id }) => !pickedPts.has(id) && (p.m || anchors.some((a) => Math.hypot(a.x - p.x, a.y - p.y) < NEAR_M)))
            .map(({ p, id }) => ({
              type: "Feature",
              properties: { id, n: p.n, m: p.m, c: KIND_COLOUR[p.k] ?? KIND_COLOUR.zaujimavost },
              geometry: { type: "Point", coordinates: ll(p.x, p.y) },
            })),
    );
    // Numbers follow the route; a place's number sits on the place.
    const order = vias.map((_, k) => k);
    if (walk) order.sort((a, b) => walk.nodes.indexOf(vias[a].node) - walk.nodes.indexOf(vias[b].node));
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
  }, [walk, vias, step, mode, starts, picked, planner, mapReady, name, goal.lat, goal.lon]);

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
    // Only the route's own points (start and picks): nothing about the visitor.
    const entry = {
      place: slug,
      mode,
      start: planner.toLonLat(start.x, start.y),
      points: vias.map((v) => planner.toLonLat(planner.d.nodes[v.node][0], planner.d.nodes[v.node][1])),
      closed,
      min: walk.min,
      m: Math.round(walk.len),
    };
    try {
      const list = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]") as unknown[];
      localStorage.setItem(SAVED_KEY, JSON.stringify([...list, entry].slice(-30)));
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
  const startLabel = start ? (mode === "bus" ? start.name ?? "" : parkName(start, t)) : "";

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-3 pb-10 pt-3">
      <div className="flex items-center gap-2">
        {step === "route" ? (
          <button type="button" onClick={() => setStep("start")} className="flex min-h-10 items-center text-sm font-bold text-[var(--accent)]">
            ‹ {t("Zmeniť štart")}
          </button>
        ) : (
          <LangLink href={`/trasa/${slug}`} className="flex min-h-10 items-center text-sm font-bold text-[var(--accent)]">
            ‹ {name}
          </LangLink>
        )}
      </div>
      <div>
        <p className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">{step === "start" ? t("Vlastná trasa · krok 1 z 2") : t("Vlastná trasa · krok 2 z 2")}</p>
        <h1 className="text-2xl font-extrabold">{step === "start" ? t("Odkiaľ pôjdete?") : t("Kadiaľ pôjdete?")}</h1>
      </div>

      {step === "start" ? (
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--segment-bg)] p-1" role="radiogroup" aria-label={t("Ako sa tam dostanete")}>
          {(["car", "bus"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => {
                setMode(m);
                setSaved(false);
              }}
              className={`min-h-14 rounded-xl text-lg font-extrabold ${mode === m ? "bg-[var(--card-bg)] text-[var(--accent)] shadow" : "text-[var(--muted)]"}`}
            >
              {m === "car" ? `🚗 ${t("Autom")}` : `🚌 ${t("Autobusom")}`}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[15px] text-[var(--muted)]">{t("Ťuknite na miesta, ktoré chcete vidieť, alebo hocikam na chodník. Túruj z nich spraví okruh. Na poradí nezáleží.")}</p>
      )}

      <div className="relative h-[52vh] min-h-[300px] overflow-hidden rounded-xl border border-[var(--border)]">
        <div ref={boxRef} className="h-full w-full" />
        {!planner && !failed && <p className="absolute inset-0 grid place-items-center text-sm text-[var(--muted)]">{t("Načítavam mapu chodníkov…")}</p>}
        {failed && <p className="absolute inset-0 grid place-items-center p-4 text-center text-sm">{t("Mapu chodníkov sa nepodarilo načítať.")}</p>}
        {planner && step === "route" && (
          <div className="absolute right-2 top-2 flex flex-col gap-2">
            <button type="button" onClick={undo} disabled={!hist.length} aria-label={t("Krok späť")} className="grid h-11 w-11 place-items-center rounded-full bg-white text-lg shadow disabled:opacity-40">
              ↶
            </button>
            <button type="button" onClick={() => change([])} disabled={!vias.length} aria-label={t("Vymazať trasu")} className="grid h-11 w-11 place-items-center rounded-full bg-white text-base shadow disabled:opacity-40">
              🗑
            </button>
          </div>
        )}
      </div>

      {step === "route" && (
        <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-[13px]" aria-label={t("Čo znamenajú farby")}>
          {kinds.map((k) => (
            <li key={k} className="flex items-center gap-1.5">
              <span aria-hidden className="h-3.5 w-3.5 rounded-full border-2 border-white shadow" style={{ background: KIND_COLOUR[k] }} />
              {kindName(k, t)}
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="grid h-5 min-w-5 place-items-center rounded-full border border-[#4a5a4f] bg-white px-1 text-[10px] font-bold">3+</span>
            {t("Viac miest, priblížte")}
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: PURPLE }} />
            {t("Vaša trasa")}
          </li>
        </ul>
      )}

      {step === "start" ? (
        <div className="flex flex-col gap-2">
          <ul className="flex max-h-[34vh] flex-col overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card-bg)]">
            {starts[mode].map((s, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => choose(mode, i)}
                  aria-pressed={i === picked[mode]}
                  className={`flex min-h-12 w-full items-center gap-3 border-b border-[var(--border)] px-3 py-2 text-left ${i === picked[mode] ? "bg-[var(--segment-bg)]" : ""}`}
                >
                  <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-extrabold text-white" style={{ background: mode === "bus" ? BUS_GREEN : CAR_BLUE }}>
                    {mode === "bus" ? "B" : "P"}
                  </span>
                  <span className="flex flex-1 flex-col">
                    <span className="text-[15px] font-bold">{mode === "bus" ? s.name : parkName(s, t)}</span>
                    <span className="text-xs text-[var(--muted)]">
                      {t("{m} od cieľa", { m: `${km(s.far, lang)} km` })}
                      {mode === "car" && s.name && s.cap ? ` · ${t("{n} miest", { n: s.cap })}` : ""}
                      {mode === "bus" && s.tram ? ` · ${t("aj električka")}` : ""}
                    </span>
                  </span>
                  {i === picked[mode] && (
                    <span aria-hidden className="text-lg text-[var(--accent)]">
                      ✓
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" disabled={!start} onClick={() => setStep("route")} className="min-h-12 rounded-xl bg-[var(--accent)] font-bold text-white disabled:opacity-40">
            {t("Ďalej: trasa")}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] p-4">
          <p className="text-sm font-bold">{mode === "bus" ? `🚌 ${startLabel}` : `🚗 ${startLabel}`}</p>
          {walk && vias.length ? (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="font-data text-2xl font-extrabold">{formatDuration(walk.min)}</span>
                <span className="text-sm text-[var(--muted)]">
                  {km(walk.len, lang)} km · ↑ {walk.up} m · {closed ? t("okruh") : t("bez návratu na štart")}
                </span>
              </div>
              {profile && (
                <svg viewBox="0 0 320 60" className="h-[60px] w-full" role="img" aria-label={t("Výškový profil trasy")}>
                  <polygon points={profile.area} fill={PURPLE} fillOpacity={0.14} />
                  <polyline points={profile.line} fill="none" stroke={PURPLE} strokeWidth={2} />
                  <text x="0" y="58" fontSize="10" fill="currentColor">
                    {profile.lo} m
                  </text>
                  <text x="320" y="58" fontSize="10" textAnchor="end" fill="currentColor">
                    {t("najvyššie {m} m", { m: profile.hi })}
                  </text>
                </svg>
              )}
              <div className="flex flex-wrap gap-1.5">
                {marked.map((k) => (
                  <span
                    key={k}
                    className="rounded-full px-2.5 py-1 text-xs font-bold"
                    style={{ background: `${TRAIL_COLOURS[k]}22`, color: k === 4 ? "#6a5200" : (TRAIL_COLOURS[k] as string) }}
                  >
                    {trailText(k, km(walk.trail[k], lang), t)}
                  </span>
                ))}
                {unmarked > 50 && <span className="rounded-full bg-[var(--segment-bg)] px-2.5 py-1 text-xs font-bold">{t("neznačené {km} km", { km: km(unmarked, lang) })}</span>}
              </div>
            </>
          ) : (
            <p className="text-[15px]">{t("Zatiaľ žiadna trasa. Ťuknite na mape na vrchol, vyhliadku alebo bufet.")}</p>
          )}
          <button type="button" role="switch" aria-checked={closed} onClick={() => change(vias, !closed)} className="flex items-center gap-3 text-left">
            <span className="flex flex-1 flex-col">
              <span className="text-[15px] font-bold">{mode === "bus" ? t("Okruh späť na zastávku") : t("Okruh späť k autu")}</span>
              <span className="text-xs text-[var(--muted)]">{closed ? t("Trasa sa vráti na štart") : t("Trasa končí pri poslednom bode")}</span>
            </span>
            <span className={`relative h-7 w-12 shrink-0 rounded-full ${closed ? "bg-[#7b3fb0]" : "bg-[var(--border)]"}`}>
              <span className={`absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow ${closed ? "left-[23px]" : "left-[3px]"}`} />
            </span>
          </button>
          <button type="button" onClick={save} disabled={!walk || !vias.length} className="min-h-12 rounded-xl bg-[#7b3fb0] font-bold text-white disabled:opacity-40">
            {saved ? t("Uložené v tomto zariadení") : t("Uložiť trasu")}
          </button>
          <p className="text-xs text-[var(--muted)]">{t("Náhľad: trasu zatiaľ ukladáme len v tomto zariadení.")}</p>
        </div>
      )}
    </div>
  );
}
