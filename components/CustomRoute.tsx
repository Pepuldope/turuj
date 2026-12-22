"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, MapMouseEvent } from "maplibre-gl";
import { PathPlanner, type PathData, type Walk } from "@/lib/customRoute";
import { MAP_STYLE_URL, MARKING_COLOR, mapPixelRatio } from "@/lib/mapLayers";
import { keepMapSharp } from "@/lib/mapSharp";
import { mapLocale } from "@/lib/mapLocale";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { formatDuration } from "@/lib/format";

/** A car park the custom route can start from (the trip's own car parks). */
export interface CustomPark {
  name: string | null;
  lat: number;
  lon: number;
  walk_m: number;
}

interface Via {
  node: number;
  /** A place from the path file (absent for a tap on a path). */
  pt?: number;
}

const PURPLE = "#7b3fb0";
const TRAIL_COLOURS = [null, MARKING_COLOR.red, MARKING_COLOR.blue, MARKING_COLOR.green, MARKING_COLOR.yellow];

const KIND_COLOUR: Record<string, string> = {
  vyhliadka: "#b8336a",
  vrchol: "#17251c",
  pramen: "#1f6fa8",
  besiedka: "#55682b",
  jedlo: "#c4510b",
  zaujimavost: "#80600a",
  voda: "#237f9e",
  naucny: "#6b5b95",
  ihrisko: "#8a5a2b",
};
const KIND_ICON: Record<string, string> = {
  vyhliadka: "🔭",
  vrchol: "⛰️",
  pramen: "💧",
  besiedka: "🛖",
  jedlo: "🍴",
  zaujimavost: "⭐",
  voda: "🌊",
  naucny: "ℹ️",
  ihrisko: "🛝",
};

/** A 36 px (18 pt) map icon: white disc with the kind's colour round it and its picture inside. */
function kindIcon(glyph: string, colour: string): ImageData | null {
  const c = document.createElement("canvas");
  c.width = c.height = 36;
  const g = c.getContext("2d");
  if (!g) return null;
  g.beginPath();
  g.arc(18, 18, 16, 0, Math.PI * 2);
  g.fillStyle = "#ffffff";
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = colour;
  g.stroke();
  g.font = "17px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = colour;
  g.fillText(glyph, 18, 19);
  return g.getImageData(0, 0, 36, 36);
}

/** Lesser-known places show once a place within this many metres is picked. */
const NEAR_M = 450;
/** Written out in full so each line has its English twin in lib/en.ts. */
function trailText(k: number, len: string, t: (s: string, v?: Record<string, string | number>) => string): string {
  if (k === 1) return t("po červenej {km} km", { km: len });
  if (k === 2) return t("po modrej {km} km", { km: len });
  if (k === 3) return t("po zelenej {km} km", { km: len });
  return t("po žltej {km} km", { km: len });
}
const SAVED_KEY = "turuj-custom-routes";

const km = (m: number, lang: string) => (Math.round(m / 100) / 10).toLocaleString(lang === "en" ? "en-GB" : "sk-SK");

/**
 * "Vlastná trasa" (Peter, 22 Dec 2026): pick a car park, then tap places (or any path) on the map; the phone makes a
 * clean loop through them (lib/customRoute.ts). Only which places are picked matters, never the order.
 */
export function CustomRoute({ slug, name, file, parks, goal }: { slug: string; name: string; file: string; parks: CustomPark[]; goal: { lat: number; lon: number } }) {
  const t = useT();
  const lang = useLang();
  const [planner, setPlanner] = useState<PathPlanner | null>(null);
  const [failed, setFailed] = useState(false);
  const [park, setPark] = useState(0);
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
        if (!live) return;
        const pl = new PathPlanner(d);
        setPlanner(pl);
        // Start with the trip's goal picked, so the map opens with a route on it (Peter, 22 Dec: an empty map felt odd).
        const [gx, gy] = pl.toXY(goal.lat, goal.lon);
        let id = -1;
        let bd = 300;
        pl.d.pts.forEach((p, i) => {
          const dd = Math.hypot(p.x - gx, p.y - gy);
          if (dd < bd) { bd = dd; id = i; }
        });
        if (id >= 0) setVias([{ node: pl.nearest(pl.d.pts[id].x, pl.d.pts[id].y), pt: id }]);
        else setVias([{ node: pl.nearest(gx, gy) }]);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [file, goal.lat, goal.lon]);

  // The car parks that sit on this map, each snapped to the nearest path.
  const parkNodes = useMemo(() => {
    if (!planner) return [];
    return parks.map((p) => {
      const [x, y] = planner.toXY(p.lat, p.lon);
      return planner.nearest(x, y);
    });
  }, [planner, parks]);

  const walk: Walk | null = useMemo(() => {
    if (!planner || !parkNodes.length) return null;
    planner.setPark(parkNodes[park]);
    const nodes = vias.map((v) => v.node);
    return closed ? planner.loop(nodes) : planner.oneWay(nodes);
  }, [planner, parkNodes, park, vias, closed]);

  const change = useCallback(
    (next: Via[], nextClosed = closed) => {
      setHist((h) => [...h, { vias, closed }]);
      setVias(next);
      setClosed(nextClosed);
      setSaved(false);
    },
    [vias, closed],
  );

  // Taps go through one handler: a number removes its point, a place adds itself (once), anywhere else adds the
  // nearest path. The latest state is read through a ref, as the map's listener is set once.
  const tapRef = useRef<(e: MapMouseEvent) => void>(() => {});
  const onTap = (e: MapMouseEvent) => {
    const m = mapRef.current;
    if (!m || !planner) return;
    const box: [[number, number], [number, number]] = [
      [e.point.x - 14, e.point.y - 14],
      [e.point.x + 14, e.point.y + 14],
    ];
    const via = m.queryRenderedFeatures(box, { layers: ["cr-via"] })[0];
    if (via) {
      const k = Number(via.properties?.k);
      change(vias.filter((_, j) => j !== k));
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
      const N = planner.d.nodes;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of planner.d.pts) if (p.m) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
      if (!isFinite(minX)) { minX = N[0][0]; maxX = N[0][0]; minY = N[0][1]; maxY = N[0][1]; }
      m = new ml.Map({
        container: boxRef.current,
        style: MAP_STYLE_URL,
        pixelRatio: mapPixelRatio(),
        attributionControl: { compact: true },
        locale: mapLocale(lang),
        bounds: [planner.toLonLat(minX, maxY), planner.toLonLat(maxX, minY)],
        fitBoundsOptions: { padding: 24 },
      });
      keepMapSharp(m);
      m.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-right");
      m.on("load", () => {
        if (!m) return;
        const empty = { type: "FeatureCollection" as const, features: [] };
        for (const [kind, colour] of Object.entries(KIND_COLOUR)) {
          const img = kindIcon(KIND_ICON[kind] ?? "•", colour);
          if (img) m.addImage(`cr-${kind}`, img, { pixelRatio: 2 });
        }
        for (const id of ["cr-route", "cr-marked", "cr-pts", "cr-vias", "cr-parks"]) m.addSource(id, { type: "geojson", data: empty });
        m.addLayer({ id: "cr-route-case", type: "line", source: "cr-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 9 } });
        m.addLayer({ id: "cr-route", type: "line", source: "cr-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": PURPLE, "line-width": 5 } });
        // Where the route follows a marked trail, the sign: white with the trail's colour, as painted on the trees.
        m.addLayer({ id: "cr-marked-white", type: "line", source: "cr-marked", layout: { "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 3.6 } });
        m.addLayer({ id: "cr-marked", type: "line", source: "cr-marked", layout: { "line-join": "round" }, paint: { "line-color": ["get", "c"], "line-width": 1.8 } });
        // Places: a round icon per kind (peak, view, spring, food…), names on the well-known ones.
        m.addLayer({
          id: "cr-pt",
          type: "symbol",
          source: "cr-pts",
          layout: {
            "icon-image": ["concat", "cr-", ["get", "k"]],
            "icon-size": ["case", ["==", ["get", "m"], 1], 1, 0.78],
            "icon-allow-overlap": true,
            "text-field": ["case", ["==", ["get", "m"], 1], ["get", "n"], ""],
            "text-font": ["Noto Sans Bold"],
            "text-size": 12,
            "text-offset": [0, 1.35],
            "text-anchor": "top",
            "text-optional": true,
          },
          paint: { "text-color": "#17251c", "text-halo-color": "#ffffff", "text-halo-width": 1.6 },
        });
        m.addLayer({ id: "cr-park", type: "circle", source: "cr-parks", paint: { "circle-color": ["case", ["==", ["get", "on"], 1], "#1f5fbf", "#8fa7cf"], "circle-radius": 9, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
        m.addLayer({ id: "cr-park-p", type: "symbol", source: "cr-parks", layout: { "text-field": "P", "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true }, paint: { "text-color": "#ffffff" } });
        m.addLayer({ id: "cr-via", type: "circle", source: "cr-vias", paint: { "circle-color": PURPLE, "circle-radius": 11, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
        m.addLayer({ id: "cr-via-n", type: "symbol", source: "cr-vias", layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true }, paint: { "text-color": "#ffffff" } });
        m.on("click", (e) => tapRef.current(e));
        for (const l of ["cr-pt", "cr-via"]) {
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
  }, [planner, lang]);

  // Keep the map's layers in step with the route and the picks.
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady || !planner) return;
    const ll = (x: number, y: number) => planner.toLonLat(x, y);
    const set = (id: string, features: GeoJSON.Feature[]) => (m.getSource(id) as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
    set("cr-route", walk ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: walk.line.map(([x, y]) => ll(x, y)) } }] : []);
    set(
      "cr-marked",
      walk ? walk.marked.map((r) => ({ type: "Feature", properties: { c: TRAIL_COLOURS[r.colour] }, geometry: { type: "LineString", coordinates: r.line.map(([x, y]) => ll(x, y)) } })) : [],
    );
    const picked = new Set(vias.map((v) => v.pt).filter((v): v is number => v !== undefined));
    const anchors = [...picked].map((i) => planner.d.pts[i]);
    set(
      "cr-pts",
      planner.d.pts
        .map((p, id) => ({ p, id }))
        .filter(({ p, id }) => !picked.has(id) && (p.m || anchors.some((a) => Math.hypot(a.x - p.x, a.y - p.y) < NEAR_M)))
        .map(({ p, id }) => ({ type: "Feature", properties: { id, n: p.n, m: p.m, k: KIND_COLOUR[p.k] ? p.k : "zaujimavost" }, geometry: { type: "Point", coordinates: ll(p.x, p.y) } })),
    );
    // Numbers follow the route; a place's number sits on the place.
    const order = vias.map((_, k) => k);
    if (walk) order.sort((a, b) => walk.nodes.indexOf(vias[a].node) - walk.nodes.indexOf(vias[b].node));
    set(
      "cr-vias",
      order.map((k, n) => {
        const v = vias[k];
        const at = v.pt !== undefined ? [planner.d.pts[v.pt].x, planner.d.pts[v.pt].y] : planner.d.nodes[v.node];
        return { type: "Feature", properties: { k, n: String(n + 1) }, geometry: { type: "Point", coordinates: ll(at[0], at[1]) } };
      }),
    );
    set(
      "cr-parks",
      parks.map((p, i) => ({ type: "Feature", properties: { on: i === park ? 1 : 0 }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } })),
    );
  }, [walk, vias, park, parks, planner, mapReady]);

  const undo = () => {
    const last = hist[hist.length - 1];
    if (!last) return;
    setHist(hist.slice(0, -1));
    setVias(last.vias);
    setClosed(last.closed);
  };

  const save = () => {
    if (!walk || !planner) return;
    // Only the route's own points (car park and picks): nothing about the visitor.
    const entry = {
      place: slug,
      park: parks[park] ? [parks[park].lat, parks[park].lon] : null,
      points: vias.map((v) => planner.toLonLat(...(planner.d.nodes[v.node].slice(0, 2) as [number, number]))),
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

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-3 pb-10 pt-3">
      <div className="flex items-center gap-2">
        <LangLink href={`/trasa/${slug}`} className="flex min-h-10 items-center text-sm font-bold text-[var(--accent)]">
          ‹ {name}
        </LangLink>
      </div>
      <h1 className="text-2xl font-extrabold">{t("Vlastná trasa")}</h1>
      <p className="text-[15px] text-[var(--muted)]">
        {t("Ťuknite na miesta, ktoré chcete vidieť, alebo hocikam na chodník. Túruj z nich spraví okruh od parkoviska. Na poradí nezáleží.")}
      </p>

      {parks.length > 1 && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("Parkovisko")}>
          {parks.map((p, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={i === park}
              onClick={() => {
                setPark(i);
                setSaved(false);
              }}
              className={`min-h-10 rounded-full border px-3 text-sm font-semibold ${i === park ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] bg-[var(--card-bg)]"}`}
            >
              P {p.name ?? (p.walk_m < 150 ? t("pri cieli") : t("{m} od cieľa", { m: `${km(p.walk_m, lang)} km` }))}
            </button>
          ))}
        </div>
      )}

      <div className="relative h-[58vh] min-h-[320px] overflow-hidden rounded-xl border border-[var(--border)]">
        <div ref={boxRef} className="h-full w-full" />
        {!planner && !failed && <p className="absolute inset-0 grid place-items-center text-sm text-[var(--muted)]">{t("Načítavam mapu chodníkov…")}</p>}
        {failed && <p className="absolute inset-0 grid place-items-center p-4 text-center text-sm">{t("Mapu chodníkov sa nepodarilo načítať.")}</p>}
        {planner && (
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

      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] p-4">
        {walk && vias.length ? (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-data text-2xl font-extrabold">{formatDuration(walk.min)}</span>
              <span className="text-sm text-[var(--muted)]">
                {km(walk.len, lang)} km · ↑ {walk.up} m · {closed ? t("okruh") : t("bez návratu k autu")}
              </span>
            </div>
            {profile && (
              <svg viewBox="0 0 320 60" className="h-[60px] w-full" role="img" aria-label={t("Výškový profil trasy")}>
                <polygon points={profile.area} fill={PURPLE} fillOpacity={0.14} />
                <polyline points={profile.line} fill="none" stroke={PURPLE} strokeWidth={2} />
                <text x="0" y="58" fontSize="10" fill="currentColor">{profile.lo} m</text>
                <text x="320" y="58" fontSize="10" textAnchor="end" fill="currentColor">{t("najvyššie {m} m", { m: profile.hi })}</text>
              </svg>
            )}
            <div className="flex flex-wrap gap-1.5">
              {marked.map((k) => (
                <span key={k} className="rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: `${TRAIL_COLOURS[k]}22`, color: k === 4 ? "#6a5200" : (TRAIL_COLOURS[k] as string) }}>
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
            <span className="text-[15px] font-bold">{t("Okruh späť k autu")}</span>
            <span className="text-xs text-[var(--muted)]">{closed ? t("Trasa sa vráti na parkovisko") : t("Trasa končí pri poslednom bode")}</span>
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
    </div>
  );
}
