"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Map as MlMap, GeoJSONSource } from "maplibre-gl";
import { MAP_STYLE_URL, slovakLabels, mapPixelRatio } from "@/lib/mapLayers";
import { keepMapSharp } from "@/lib/mapSharp";
import { fetchLines } from "@/lib/packedLines";
import { mapLocale } from "@/lib/mapLocale";

export interface HubPoint {
  slug: string;
  name: string;
  colour: string;
  lon: number;
  lat: number;
}

const MAP_DATA = "/data/map";

/**
 * The hub's area on the real map (C250, Peter 5 Dec: the drawn outline was weak): terrain and
 * places from OpenFreeMap, the region outlined, each trip's route from the home map's own line
 * file (same URL, so a visitor who has seen the home page already has it), a dot per trip in its
 * kind's colour, the best known numbered. A tap on a dot opens the trip. Loads only when it
 * comes near the screen; until then (and without JavaScript) the drawn map underneath shows.
 */
export function HubLiveMap({ points, top, area, bounds }: { points: HubPoint[]; top: HubPoint[]; area: [number, number][] | null; bounds: [number, number, number, number] }) {
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let map: MlMap | null = null;
    let gone = false;
    const start = async () => {
      const ml = await import("maplibre-gl");
      if (gone || !box.current) return;
      map = new ml.Map({
        container: box.current,
        style: MAP_STYLE_URL,
        pixelRatio: mapPixelRatio(),
        bounds: [
          [bounds[0], bounds[1]],
          [bounds[2], bounds[3]],
        ],
        fitBoundsOptions: { padding: 28 },
        attributionControl: { compact: true },
        cooperativeGestures: true,
        locale: mapLocale("sk"),
      });
      slovakLabels(map);
      map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      keepMapSharp(map);
      const m = map;
      m.on("load", async () => {
        if (gone) return;
        if (area) {
          m.addSource("area", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [area] } } });
          m.addLayer({ id: "area-fill", type: "fill", source: "area", paint: { "fill-color": "#1769d1", "fill-opacity": 0.06 } });
          m.addLayer({ id: "area-line", type: "line", source: "area", paint: { "line-color": "#1769d1", "line-width": 2, "line-dasharray": [3, 2], "line-opacity": 0.7 } });
        }
        m.addSource("routes", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addLayer({ id: "routes-case", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2.5, 12, 5] } });
        m.addLayer({ id: "routes", type: "line", source: "routes", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "c"], "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.2, 12, 3] } });
        m.addSource("trips", {
          type: "geojson",
          data: { type: "FeatureCollection", features: points.map((p) => ({ type: "Feature", properties: { s: p.slug, n: p.name, c: p.colour }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } })) },
        });
        m.addLayer({ id: "trips", type: "circle", source: "trips", paint: { "circle-color": ["get", "c"], "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 4, 11, 7], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });
        m.addLayer({
          id: "trip-names",
          type: "symbol",
          source: "trips",
          minzoom: 10,
          layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true },
          paint: { "text-color": "#14233b", "text-halo-color": "#fff", "text-halo-width": 1.5 },
        });
        top.forEach((p, i) => {
          const dot = document.createElement("a");
          dot.href = `/trasa/${p.slug}`;
          dot.title = p.name;
          dot.textContent = String(i + 1);
          dot.style.cssText = `display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:${p.colour};color:#fff;font:800 13px/1 system-ui,sans-serif;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);text-decoration:none`;
          new ml.Marker({ element: dot }).setLngLat([p.lon, p.lat]).addTo(m);
        });
        m.on("mouseenter", "trips", (e) => {
          m.getCanvas().style.cursor = "pointer";
          setHover((e.features?.[0]?.properties?.n as string) ?? null);
        });
        m.on("mouseleave", "trips", () => {
          m.getCanvas().style.cursor = "";
          setHover(null);
        });
        m.on("click", "trips", (e) => {
          const s = e.features?.[0]?.properties?.s as string | undefined;
          if (s) router.push(`/trasa/${s}`);
        });
        setReady(true);
        // The routes: the home map's own overview file, only this hub's trips, each in its kind's colour.
        try {
          const meta = (await (await fetch(`${MAP_DATA}/meta.json`)).json()) as { generated_at: string };
          const lines = await fetchLines(`${MAP_DATA}/overview.json?v=${meta.generated_at}`);
          if (!lines || gone) return;
          const colour = new Map(points.map((p) => [p.slug, p.colour]));
          const features = lines.features.filter((f) => colour.has(f.properties?.s)).map((f) => ({ ...f, properties: { c: colour.get(f.properties?.s) } }));
          (m.getSource("routes") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
        } catch {
          // No routes: the dots still show every trip.
        }
      });
    };
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          void start();
        }
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      gone = true;
      io.disconnect();
      map?.remove();
    };
    // The page is static: its points never change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div ref={box} className={`absolute inset-0 transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`} />
      {hover && <span className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-[var(--card-bg)] px-2.5 py-1 text-[13px] font-semibold shadow">{hover}</span>}
    </>
  );
}
