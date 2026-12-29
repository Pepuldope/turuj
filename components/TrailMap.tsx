"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FilterSpecification, GeoJSONSource, Map as MlMap, Marker, Popup, StyleSpecification } from "maplibre-gl";
import type { BBox, LatLng } from "@/lib/types";
import { MAP_STYLE_URL, slovakLabels, mapIconScale, mapPixelRatio } from "@/lib/mapLayers";
import { keepMapSharp } from "@/lib/mapSharp";
import { onMapFocus, recentFocus } from "@/lib/mapFocus";
import type { MapFocus } from "@/lib/mapFocus";
import type { MapFit } from "@/lib/mapFocus";
import { keepInSlovakia } from "@/lib/slovakia";
import { UI_ICON } from "@/lib/uiIcons";
import { POPULARITY_RAMP, POPULARITY_TOP_OUTLINE } from "@/lib/palette";
import { attachTrailNetwork } from "@/lib/trailNetwork";
import type { NetworkMode } from "@/lib/trailNetwork";
import { useUserLocation } from "@/lib/userLocation";
import { pageLang, tr } from "@/lib/lang";
import { mapLocale } from "@/lib/mapLocale";
import { keepMap, mapShown, takeKeptMap } from "@/lib/keptMap";
import type { KeptLive, KeptMap } from "@/lib/keptMap";
import { foldAttribution } from "@/lib/mapAttribution";
import { keepGesturesOnResize, MAP_GROW } from "@/lib/mapGestures";
import { announcePinOpen, isHoverablePin, setHoveredPin, setPinOpen, useHoveredPin, useOpenPins } from "@/lib/pinHover";

type MapLibre = typeof import("maplibre-gl");

export type TrackState = "normal" | "selected" | "dimmed";

export interface MapTrack {
  slug: string;
  /** The trail's name, kept on the map feature. */
  label?: string;
  points: [number, number][];
  /** Line colour: the trail's KST marking (lib/mapLayers trackColor). */
  color: string;
  state: TrackState;
  /** Arrows along the line in walking order: a loop reads differently clockwise and back (Peter, 2026-10-29). */
  arrows?: boolean;
}

/** The way off the trail to an added stop and back, in the place's own colour. */
export interface SideLeg {
  /** The stop's place id: its row in the plan lights this leg up on a hover. */
  id?: string;
  points: [number, number][];
  colour: string;
}


export type MarkerKind = "trailhead" | "parking" | "transit-autobus" | "transit-elektricka" | "transit-vlak" | "poi" | "goal" | "mark" | "me";

export interface MapMarker {
  id: string;
  kind: MarkerKind;
  location: LatLng;
  title: string;
  /** Extra popup lines (plain text). */
  lines?: string[];
  dimmed?: boolean;
  active?: boolean;
  /** Clicking the marker selects this trail (home page). */
  trailSlug?: string;
  /** Clicking the marker runs this (e.g. pick this parking). */
  onClick?: () => void;
  /** Pin colour and pictogram (places on the way), instead of the kind's default look. */
  colour?: string;
  icon?: string;
  /** A button in the popup (a place on the way: add it as a stop). */
  action?: { label: string; onClick: () => void };
  /** A short text by the pin, always shown (the day map: the time you are there). */
  label?: string;
  /** Which side of the pin the label sits on (default right). */
  labelSide?: "left" | "right";
}

interface Props {
  tracks: MapTrack[];
  markers: MapMarker[];
  /** The map re-fits to this box whenever it changes. */
  bounds: BBox | null;
  /** Changes to fit `bounds` again although the box itself stayed the same (a plan step opened again). */
  refit?: number | string;
  /** Which plan step this map belongs to: it answers only "show it on the map" events of that scope (lib/mapFocus.ts). The big map has none and answers all. */
  scope?: MapFit;
  /** The frame of a step's default view: the least zoomed-out a centred pick may be. */
  focusFloor?: (scope?: MapFit) => BBox | null;
  /** On first view, centre on this (a parking picked earlier) instead of fitting `bounds`. */
  openOn?: { location: LatLng; context?: LatLng };
  onSelectTrail?: (slug: string) => void;
  /** The pointer moved onto a track (its slug) or off every track (null). */
  onHoverTrail?: (slug: string | null) => void;
  /** False: no hover highlight at all on this map's pins (the day map). Default true. */
  hover?: boolean;
  /** Drive from the trip's start to the parking, drawn dashed under the trail. */
  driveLeg?: [number, number][];
  /** On foot from where the car stops to the trail start, drawn dotted. */
  walkLeg?: [number, number][];
  /** On a loop left nearer the car: the walk from there back to the car, drawn like the walk leg. */
  exitLeg?: [number, number][];
  /** Side trips off the trail to the stops the group added, drawn dashed in the site blue. */
  sideLegs?: SideLeg[];
  /** Every marked trail in Slovakia under ours: "full" coloured by popularity, "context" faint. */
  network?: NetworkMode;
  ariaLabel: string;
  className?: string;
  /**
   * Keeps this map alive across a soft navigation: while it unmounts it is parked under this key, and the map
   * that mounts next with the same key takes it over (lib/keptMap.ts). The routes of one place share the key.
   */
  persistKey?: string;
  /** Adds its own layer to the map once it is ready (the day map's walker); returns what removes it. Keep the function stable: a new one re-adds the layer. */
  onMap?: (ml: MapLibre, map: MlMap) => (() => void) | void;
}

const MARKER_GLYPH: Record<MarkerKind, string> = {
  trailhead: "",
  parking: "P",
  "transit-autobus": "",
  "transit-elektricka": "",
  "transit-vlak": "",
  poi: "*",
  goal: "",
  mark: "",
  me: "",
};

const pictogram = (svg: string) => `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">${svg}</svg>`;

/** Stops show the bus or train, as in the rest of the page. */
const MARKER_ICON: Partial<Record<MarkerKind, string>> = {
  "transit-autobus": pictogram(UI_ICON.bus),
  "transit-elektricka": pictogram(UI_ICON.bus),
  "transit-vlak": pictogram(UI_ICON.train),
};

/**
 * The base map's own points of interest (shops, stops, peaks, parkings...)
 * would double ours: hide them and keep only our pins. Place, road and water
 * names stay.
 */
const BASE_POI_SOURCE_LAYERS = new Set(["poi", "mountain_peak", "aerodrome_label"]);

export function hideBasePois(map: MlMap) {
  for (const layer of map.getStyle()?.layers ?? []) {
    const sourceLayer = (layer as { "source-layer"?: string })["source-layer"];
    if (layer.type === "symbol" && sourceLayer && BASE_POI_SOURCE_LAYERS.has(sourceLayer)) {
      map.setLayoutProperty(layer.id, "visibility", "none");
    }
  }
}

const MARKER_CLASS: Record<MarkerKind, string> = {
  trailhead: "mt-pin-trailhead",
  parking: "mt-pin-parking",
  "transit-autobus": "mt-pin-transit",
  "transit-elektricka": "mt-pin-transit",
  "transit-vlak": "mt-pin-transit",
  poi: "mt-pin-poi",
  goal: "mt-pin-goal",
  mark: "mt-pin-mark",
  me: "mt-pin-me",
};

export const SLOVAKIA: [[number, number], [number, number]] = [
  [16.8, 47.7],
  [22.6, 49.6],
];
const FIT_PADDING = 32;
/** Below this zoom every pin is drawn smaller: full size they covered the route (Peter, 16 Dec 2026: smaller, never hidden). */
const FAR_ZOOM = 13.5;

/** [lat, lon] (our data) -> [lon, lat] (GeoJSON / MapLibre). */
const lngLat = (p: [number, number]): [number, number] => [p[1], p[0]];

function popupContent(title: string, lines: string[] = [], action?: MapMarker["action"]): HTMLElement {
  const el = document.createElement("div");
  const h = document.createElement("strong");
  h.textContent = title;
  el.appendChild(h);
  for (const line of lines) {
    const p = document.createElement("div");
    p.textContent = line;
    el.appendChild(p);
  }
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mt-popup-action";
    b.textContent = action.label;
    b.addEventListener("click", action.onClick);
    el.appendChild(b);
  }
  return el;
}

/** Space kept between an open popup and the map's border, px (the bottom one clears the attribution button). */
/** Half the size of a pin, px (the active ones are 30 wide). */
const PIN_HALF = 16;
const POPUP_PAD = { top: 12, right: 12, bottom: 30, left: 12 };

/**
 * A place's popup, always whole inside the map frame: no wider than the map, and the map pans by just enough
 * to bring all of it (the "+" button last) into view. MapLibre picks the side the popup opens to, but it can't
 * see the zoom buttons or a short map, and its own pan-to-fit is off.
 */
function keepPopupInView(map: MlMap, popup: Popup) {
  const fitOnce = (pass: number) => {
    const el = popup.getElement();
    if (!el || !popup.isOpen()) return;
    const box = map.getContainer().getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // The place's own pin counts too: the popup and the pin must be in view together.
    const at = map.project(popup.getLngLat());
    const pin = { left: box.left + at.x - PIN_HALF, right: box.left + at.x + PIN_HALF, top: box.top + at.y - PIN_HALF, bottom: box.top + at.y + PIN_HALF };
    const lo = { x: box.left + POPUP_PAD.left, y: box.top + POPUP_PAD.top };
    const hi = { x: box.right - POPUP_PAD.right, y: box.bottom - POPUP_PAD.bottom };
    // Per axis: the least shift that brings both in; when they can't both fit, the pin stays in (and the popup's far
    // edge, where the "+" button is, as far as that allows).
    const shift = (min: number, max: number, pMin: number, pMax: number, loE: number, hiE: number, keepFar: boolean) => {
      const uMin = Math.min(min, pMin);
      const uMax = Math.max(max, pMax);
      let d = 0;
      if (uMax - uMin <= hiE - loE) d = uMin < loE ? loE - uMin : uMax > hiE ? hiE - uMax : 0;
      else d = keepFar ? hiE - uMax : loE - uMin;
      // The pin never leaves the frame.
      if (pMin + d < loE) d = loE - pMin;
      if (pMax + d > hiE) d = hiE - pMax;
      return d;
    };
    const dx = shift(r.left, r.right, pin.left, pin.right, lo.x, hi.x, false);
    const dy = shift(r.top, r.bottom, pin.top, pin.bottom, lo.y, hi.y, true);
    if (!dx && !dy) return;
    // The popup's own box moves with the map, so check again once it stopped (the side it opens to can flip).
    if (pass < 2) map.once("moveend", () => fitOnce(pass + 1));
    map.panBy([-dx, -dy], { duration: reducedMotion() ? 0 : 250, essential: true });
  };
  popup.on("open", () => {
    popup.setMaxWidth(`${Math.max(140, Math.min(240, map.getContainer().clientWidth - POPUP_PAD.left - POPUP_PAD.right))}px`);
    requestAnimationFrame(() => fitOnce(0));
  });
}

/** A white chevron pointing along the line (east = forwards), 18 px, drawn at the map's picture scale (mapIconScale). */
function arrowImage(): ImageData {
  const size = 18 * mapIconScale();
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.scale(size / 36, size / 36); // the drawing below is in 2x units
  // A white disc with a dark edge, readable on every line colour, and a dark chevron in it.
  g.beginPath();
  g.arc(18, 18, 15, 0, Math.PI * 2);
  g.fillStyle = "#ffffff";
  g.fill();
  g.strokeStyle = "rgba(23, 33, 58, 0.45)";
  g.lineWidth = 2;
  g.stroke();
  g.beginPath();
  g.moveTo(14, 10.5);
  g.lineTo(22, 18);
  g.lineTo(14, 25.5);
  g.lineCap = "round";
  g.lineJoin = "round";
  g.strokeStyle = "#17213a";
  g.lineWidth = 4.5;
  g.stroke();
  return g.getImageData(0, 0, size, size);
}

const NO_PINS: ReadonlySet<string> = new Set();

function pinElement(className: string, glyph: string, title: string): HTMLElement {
  const el = document.createElement("div");
  el.className = `mt-pin ${className}`;
  el.textContent = glyph;
  el.title = title;
  // MapLibre names every pin "Map marker" for screen readers unless it already has a label.
  el.setAttribute("aria-label", title);
  return el;
}

/**
 * The day map frames the walk with small margins (Peter, 17 Nov, C187), more on top for the walker's time pill at a
 * summit. The pins' labels switch sides where they would run off the map (the markers effect).
 */
const DAY_FIT_PADDING = { top: 44, bottom: 14, left: 14, right: 14 };
type FitPadding = number | typeof DAY_FIT_PADDING;

/**
 * The plain fit's margins. A phone's small map gets thin ones: with 32 px (and more) half its height went to padding
 * and the route was a speck (Peter, 16 Dec 2026). Never more than a quarter of the map.
 */
function edgePad(map: MlMap) {
  const el = map.getContainer();
  const w = el.clientWidth;
  const h = el.clientHeight;
  // The computer's intro card (400 x 340) has no button over its top: even margins.
  if (w >= 640 || (w >= 340 && h >= 300)) return FIT_PADDING;
  // A phone's small map: thin margins, but the top clears the "Celá mapa" button, which covered the top of the trip
  // (Peter, 16 Dec 2026).
  return { top: Math.min(52, Math.floor(h / 4)), bottom: Math.min(16, Math.floor(h / 10)), left: 14, right: 14 };
}

/**
 * A phone step's map grown by a touch (PlanStep growMap, Peter 29 Dec 2026: the first drag on the map should go on
 * moving it). The map takes its grown height at once, before MapLibre sees the touch, and is set so that what shows
 * stays where it is; the box then opens round it, so nothing moves under the finger and no resize ends the drag.
 * A plain tap (the map not moved) glides back to the middle it had, as a grow did before. Once the box gets smaller
 * again (the pull tab, a swipe off the map) the map follows the box as before. Returns the clean-up.
 */
function followGrow(el: HTMLElement, slot: HTMLElement, map: MlMap): () => void {
  let grownTo = 0;
  let slotH = 0;
  let endTouch: (() => void) | null = null;
  const release = () => {
    if (!grownTo) return;
    grownTo = 0;
    el.style.height = "";
  };
  const onGrow = (ev: Event) => {
    const h = Math.round((ev as CustomEvent<number>).detail);
    if (!(ev.target instanceof Node) || !ev.target.contains(el)) return;
    const w = el.clientWidth;
    const before = el.clientHeight;
    if (!w || !before || h <= before + 1) return;
    const from = map.getCenter();
    // The point that will be the middle of the taller map, measured now, while the map is still short.
    const middle = map.unproject([w / 2, h / 2]);
    el.style.height = `${h}px`;
    grownTo = h;
    slotH = slot.clientHeight;
    map.resize();
    map.jumpTo({ center: middle });
    endTouch?.();
    let moved = false;
    const onMove = (m: { originalEvent?: unknown }) => {
      if (m.originalEvent) moved = true;
    };
    map.on("movestart", onMove);
    const grewAt = performance.now();
    const up = () => {
      endTouch?.();
      if (moved) return;
      // Once the box has opened (0.3 s, globals.css): a resize while it opens would cut the glide short.
      window.setTimeout(
        () => {
          if (grownTo !== h) return;
          if (reducedMotion()) map.jumpTo({ center: from });
          else map.easeTo({ center: from, duration: 350 });
        },
        Math.max(0, 340 - (performance.now() - grewAt))
      );
    };
    const off = () => {
      map.off("movestart", onMove);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", off);
      endTouch = null;
    };
    endTouch = off;
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", off);
  };
  // The box got smaller (or bigger than the map, a turned phone): the map follows the box again.
  const watch = new ResizeObserver(() => {
    if (!grownTo) return;
    const now = slot.clientHeight;
    if (now < slotH - 0.5 || now > grownTo + 1) release();
    else slotH = now;
  });
  watch.observe(slot);
  document.addEventListener(MAP_GROW, onGrow);
  return () => {
    endTouch?.();
    watch.disconnect();
    document.removeEventListener(MAP_GROW, onGrow);
    release();
  };
}

/** Size the map's canvas to its box if they differ. A fit made on a stale size frames the wrong area: the computer's
 * map moves between the intro card and the full pane, and the route sat in a corner (Peter, 23 Dec 2026). */
function syncSize(map: MlMap) {
  const el = map.getContainer();
  const c = map.getCanvas();
  if (Math.abs(c.clientWidth - el.clientWidth) > 1 || Math.abs(c.clientHeight - el.clientHeight) > 1) map.resize();
}

function fit(map: MlMap, b: BBox, duration = 0, padding: FitPadding = FIT_PADDING) {
  syncSize(map);
  if (padding === FIT_PADDING) padding = edgePad(map);
  map.fitBounds(
    [
      [b.sw.lon, b.sw.lat],
      [b.ne.lon, b.ne.lat],
    ],
    { padding, maxZoom: 15, duration }
  );
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Never closer than this when centring on a pick. */
const CENTRE_MAX_ZOOM = 16;

/**
 * Centre on `item` at a zoom that shows `context` too (the trailhead, the join point): the box around
 * both, mirrored about the item so it stays in the middle. Not closer than 16, not wider than `floor`
 * (the step's default view).
 */
function centreOn(map: MlMap, item: LatLng, context: LatLng | undefined, floor: BBox | null, duration: number) {
  syncSize(map);
  let zoom = CENTRE_MAX_ZOOM;
  if (context) {
    const lons = [context.lon, 2 * item.lon - context.lon];
    const lats = [context.lat, 2 * item.lat - context.lat];
    const cam = map.cameraForBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 40, maxZoom: CENTRE_MAX_ZOOM }
    );
    if (cam?.zoom !== undefined) zoom = Math.min(zoom, cam.zoom);
  }
  if (floor) {
    const base = map.cameraForBounds(
      [
        [floor.sw.lon, floor.sw.lat],
        [floor.ne.lon, floor.ne.lat],
      ],
      { padding: FIT_PADDING, maxZoom: 15 }
    );
    if (base?.zoom !== undefined) zoom = Math.max(zoom, base.zoom);
  }
  map.easeTo({ center: [item.lon, item.lat], zoom: Math.min(zoom, CENTRE_MAX_ZOOM), duration, essential: true });
}

/**
 * Where the last trip map stood. Opening another route is a new page, so its map is a new
 * one; it starts where the last left off and glides to its trail instead of jumping there.
 */
let lastCamera: { center: [number, number]; zoom: number; at: number } | null = null;
const GLIDE_WITHIN_MS = 15_000;

export const FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "background", type: "background", paint: { "background-color": "#e4ebe3" } }],
};

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

/**
 * MapLibre map on OpenFreeMap vector tiles. Trails are our own lines in their
 * KST colour with a white casing (like the painted marks); drive leg dashed.
 */
/** A tap this close to a pin's middle (px) goes to the pin, not the route line under it. */
const PIN_REACH_PX = 26;

export function TrailMap({
  tracks,
  markers,
  bounds,
  refit = 0,
  scope,
  focusFloor,
  openOn,
  onSelectTrail,
  onHoverTrail,
  hover = true,
  driveLeg,
  walkLeg,
  exitLeg,
  sideLegs,
  network,
  ariaLabel,
  className,
  persistKey,
  onMap,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [ctx, setCtx] = useState<{ ml: MapLibre; map: MlMap } | null>(null);
  const onSelectRef = useRef(onSelectTrail);
  const onHoverRef = useRef(onHoverTrail);
  // The fit's margin, kept in a ref for the map's own handlers (resize) set up once.
  const padRef = useRef<FitPadding>(FIT_PADDING);
  useLayoutEffect(() => {
    padRef.current = scope === "day" ? DAY_FIT_PADDING : FIT_PADDING;
  }, [scope]);
  const fittedRef = useRef(false);
  // The map came from the last page of this place: it is already placed, and a focus request made just before
  // (the route pick) was answered by that page's map.
  const adoptedRef = useRef(false);
  // The bounds effect has run once since a kept map was adopted.
  const adoptedFitRef = useRef(false);
  // Until this time (performance.now) the map keeps a route pick's frame: no settling refits.
  const holdUntilRef = useRef(0);
  const persistRef = useRef(persistKey);
  const networkRef = useRef(network);
  const boundsRef = useRef<BBox | null>(bounds);
  // The view was centred on a pick: a resize keeps it instead of fitting the step's default view again.
  const centredRef = useRef(false);
  // The visitor pressed, touched or scrolled the map since the last fit: it is theirs now, no settling refit.
  const touchedRef = useRef(false);
  const floorRef = useRef(focusFloor);
  const openOnRef = useRef(openOn);
  // The pins and what the map's handlers call live on the map itself, so they go with it when it is kept.
  const liveRef = useRef<KeptLive>({ select: () => {}, hover: () => {}, hoverOn: () => false, hovered: null, markers: [], markerIds: [], userMarkers: [] });
  const { fix, start } = useUserLocation();

  useEffect(() => {
    onSelectRef.current = onSelectTrail;
    onHoverRef.current = onHoverTrail;
    floorRef.current = focusFloor;
    openOnRef.current = openOn;
    persistRef.current = persistKey;
  }, [onSelectTrail, onHoverTrail, focusFloor, openOn, persistKey]);

  // Create the map once (or take over the parked one of this place); park or tear it down on unmount.
  // A layout effect: the kept map is back in the page in the same frame the new page shows, with no empty one between.
  useLayoutEffect(() => {
    let cancelled = false;
    let entry: KeptMap | null = null;
    let observer: ResizeObserver | null = null;
    let unbindGrow: (() => void) | null = null;

    // Puts the map into this component's slot and hands it to the effects below once it is loaded.
    function bind(e: KeptMap) {
      entry = e;
      if (persistRef.current) mapShown(persistRef.current, true);
      liveRef.current = e.live;
      e.live.select = (slug) => onSelectRef.current?.(slug);
      e.live.hover = (slug) => onHoverRef.current?.(slug);
      e.live.hoverOn = () => !!onHoverRef.current;
      containerRef.current!.appendChild(e.el);
      const map = e.map;
      // The map sits in flex/sticky containers whose size can change: keep the
      // requested area in view rather than whatever zoom fit the old size.
      // A kept map was sized on adoption already: its first call is a real change (the step turning current), not the
      // initial size, and skipping it left a small canvas in a bigger box (19 Dec 2026).
      let firstResize = !adoptedRef.current;
      // A phone step's map grows and shrinks over many frames (the pull tab, Peter 17 Dec 2026). Refitting it on each
      // frame re-zoomed it with fresh tiles and it blinked; a plain resize cleared the canvas for a frame. Now a height
      // change keeps the zoom and the centre and draws at once (redraw), with no blank frame; only a new width (a turned
      // phone, a wider layout) frames the area again, once the size has settled.
      let lastW = e.el.clientWidth;
      let settle: ReturnType<typeof setTimeout> | undefined;
      observer = new ResizeObserver(() => {
        // The first call is the initial size: the bounds effect places the view (maybe gliding).
        if (firstResize) {
          firstResize = false;
          return;
        }
        map.resize();
        map.redraw();
        const w = e.el.clientWidth;
        if (w === lastW) return;
        lastW = w;
        clearTimeout(settle);
        settle = setTimeout(() => {
          if (boundsRef.current && !centredRef.current && performance.now() > holdUntilRef.current) fit(map, boundsRef.current, 0, padRef.current);
        }, 180);
      });
      observer.observe(e.el);
      unbindGrow = followGrow(e.el, containerRef.current!, map);
      for (const ev of ["pointerdown", "wheel", "touchstart"]) e.el.addEventListener(ev, () => (touchedRef.current = true), { passive: true });
      const ready = () => !cancelled && setCtx({ ml: e.ml, map });
      if (e.loaded) ready();
      else e.onLoad = ready;
    }

    async function init() {
      // The map of the route page just left: same canvas, same tiles, no rebuild.
      const kept = takeKeptMap(persistRef.current);
      if (kept) {
        fittedRef.current = true;
        adoptedRef.current = true;
        bind(kept);
        // It sat detached (zero-sized) for a moment: its canvas takes the slot's size again.
        kept.map.resize();
        return;
      }
      const ml = await import("maplibre-gl");
      if (cancelled || !containerRef.current) return;

      const from = lastCamera && Date.now() - lastCamera.at < GLIDE_WITHIN_MS ? lastCamera : null;
      if (from) fittedRef.current = true; // the first fit glides from there
      const el = document.createElement("div");
      el.className = "h-full w-full";
      // In the page before the map is made, so it measures the slot.
      containerRef.current.appendChild(el);
      const map = new ml.Map({
        container: el,
        style: MAP_STYLE_URL,
        ...(from ? { center: from.center, zoom: from.zoom } : { bounds: SLOVAKIA }),
        attributionControl: { compact: true },
        locale: mapLocale(pageLang()),
        cooperativeGestures: false,
        dragRotate: false,
        pitchWithRotate: false,
        // Flat only: a two-finger drag on phones tilted the map into 3D by accident (Peter, 2026-10-24).
        touchPitch: false,
        maxPitch: 0,
        pixelRatio: mapPixelRatio(),
      });
      slovakLabels(map);
      keepMapSharp(map);
      let detachNetwork: (() => void) | null = null;
      let detachLimit: (() => void) | null = null;
      const live: KeptLive = { select: () => {}, hover: () => {}, hoverOn: () => false, hovered: null, markers: [], markerIds: [], userMarkers: [] };
      const e: KeptMap = {
        el,
        map,
        ml,
        live,
        loaded: false,
        onLoad: null,
        timer: null,
        dispose: () => {
          if (e.timer) clearTimeout(e.timer);
          detachNetwork?.();
          detachLimit?.();
          map.remove();
          el.remove();
        },
      };
      map.touchZoomRotate.disableRotation();
      keepGesturesOnResize(map);
      foldAttribution(el, map);
      map.on("moveend", () => {
        const c = map.getCenter();
        lastCamera = { center: [c.lng, c.lat], zoom: map.getZoom(), at: Date.now() };
      });
      map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");

      // Base map unreachable (offline, blocked): fall back to a plain background
      // so the trail, pins and drive leg still show.
      let styleFailed = false;
      map.on("error", (ev) => {
        if (styleFailed || map.isStyleLoaded() || !String(ev.error?.message).includes(MAP_STYLE_URL)) return;
        styleFailed = true;
        map.setStyle(FALLBACK_STYLE);
      });

      const far = () => map.getContainer().classList.toggle("mt-far", map.getZoom() < FAR_ZOOM);
      map.on("zoom", far);
      map.on("load", () => {
        far();
        hideBasePois(map);
        detachLimit = keepInSlovakia(map);
        // Under everything of ours: the whole trail network.
        if (networkRef.current) detachNetwork = attachTrailNetwork(map, networkRef.current, POPULARITY_RAMP, POPULARITY_TOP_OUTLINE);
        map.addSource("drive", { type: "geojson", data: EMPTY });
        map.addSource("tracks", { type: "geojson", data: EMPTY });
        map.addSource("walk", { type: "geojson", data: EMPTY });
        map.addSource("side", { type: "geojson", data: EMPTY });
        map.addLayer({
          id: "drive-casing",
          type: "line",
          source: "drive",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#ffffff", "line-width": 7.5, "line-opacity": 0.9 },
        });
        // Getting there in one dark ink: the drive solid, the walks on foot dotted, the trail in its
        // marking colours (Peter, 2026-10-23: four looks were too much; 2026-10-24: a grey drive
        // blended into the map and the other routes).
        map.addLayer({
          id: "drive-line",
          type: "line",
          source: "drive",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#17213a", "line-width": 3.5 },
        });
        // White band under the colour, like the painted KST mark.
        map.addLayer({
          id: "track-casing",
          type: "line",
          source: "tracks",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#ffffff",
            // Other routes ("normal") get no white band: they run as a thin line on top (below).
            "line-width": ["match", ["get", "state"], "selected", 10, "dimmed", 5, 0],
            "line-opacity": ["match", ["get", "state"], "dimmed", 0.4, 1],
          },
        });
        map.addLayer({
          id: "track-line",
          type: "line",
          source: "tracks",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["get", "color"],
            "line-width": ["match", ["get", "state"], "selected", 5, "dimmed", 2.5, 2],
            "line-opacity": ["match", ["get", "state"], "dimmed", 0.35, 1],
          },
        });
        // Which way a loop goes: small white chevrons along the picked line.
        map.addImage("track-arrow", arrowImage(), { pixelRatio: mapIconScale() });
        map.addLayer({
          id: "track-arrows",
          type: "symbol",
          source: "tracks",
          filter: ["==", ["get", "arrows"], true],
          layout: {
            "symbol-placement": "line",
            "symbol-spacing": 140,
            "icon-image": "track-arrow",
            "icon-rotation-alignment": "map",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });
        // Parking -> trail start on foot: small dots, on top of the trail's start.
        map.addLayer({
          id: "walk-casing",
          type: "line",
          source: "walk",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#ffffff", "line-width": 6, "line-opacity": 0.85 },
        });
        map.addLayer({
          id: "walk-line",
          type: "line",
          source: "walk",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#17213a", "line-width": 3, "line-dasharray": [0.1, 1.8] },
        });
        // Off the trail to an added stop and back: solid in the place's own colour on a white edge, over
        // everything else, so it is never lost under the trail (Peter, 2026-10-24).
        map.addLayer({
          id: "side-casing",
          type: "line",
          source: "side",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#ffffff", "line-width": 9 },
        });
        map.addLayer({
          id: "side-line",
          type: "line",
          source: "side",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": ["get", "colour"], "line-width": 5 },
        });
        // The leg of the stop the mouse is on (its row or its pin): the site blue on top, a bit thicker.
        // Filtered to nothing until a hover sets the id (the map stays light in both themes).
        const noSide = ["==", ["get", "id"], ""];
        map.addLayer({
          id: "side-hover-casing",
          type: "line",
          source: "side",
          filter: noSide as FilterSpecification,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#ffffff", "line-width": 11 },
        });
        map.addLayer({
          id: "side-hover-line",
          type: "line",
          source: "side",
          filter: noSide as FilterSpecification,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#1769d1", "line-width": 7 },
        });
        // Wide invisible line so thin tracks are easy to tap.
        map.addLayer({
          id: "track-hit",
          type: "line",
          source: "tracks",
          paint: { "line-color": "#000000", "line-width": 18, "line-opacity": 0 },
        });
        // The pin closest to a tap, if the tap landed within a finger's width of it.
        const nearestMarker = (at: { x: number; y: number }) => {
          let best: Marker | null = null;
          let bestD = PIN_REACH_PX;
          for (const m of live.markers) {
            const p = map.project(m.getLngLat());
            const d = Math.hypot(p.x - at.x, p.y - at.y);
            if (d < bestD) [best, bestD] = [m, d];
          }
          return best;
        };
        map.on("click", "track-hit", (ev) => {
          // A tap on a pin, or right beside one, is for the pin (its popup, "Pridať zastávku"), not the route under it.
          const target = ev.originalEvent.target as Element | null;
          if (target?.closest?.(".maplibregl-marker, .maplibregl-popup")) return;
          const near = nearestMarker(ev.point);
          if (near) {
            // Its own tap actions (pick the parking...) and its popup, as if the pin itself was hit.
            near.getElement().dispatchEvent(new MouseEvent("click"));
            if (!near.getPopup()?.isOpen()) near.togglePopup();
            return;
          }
          const slug = ev.features?.[0]?.properties?.slug as string | undefined;
          if (slug) live.select(slug);
        });
        map.on("mousemove", "track-hit", (ev) => {
          if (!live.hoverOn()) return;
          map.getCanvas().style.cursor = "pointer";
          // Where routes overlap the topmost feature under the cursor is whichever is drawn last, and the hovered
          // route is drawn on top: so keep the hovered one while it is still under the cursor, or it flips back and forth.
          const slugs = map
            .queryRenderedFeatures(ev.point, { layers: ["track-hit"] })
            .map((f) => f.properties?.slug as string | undefined)
            .filter((x): x is string => !!x);
          const first = ev.features?.[0]?.properties?.slug as string | undefined;
          const keep = live.hovered && slugs.includes(live.hovered) ? live.hovered : null;
          live.hovered = keep ?? first ?? null;
          live.hover(live.hovered);
        });
        map.on("mouseleave", "track-hit", () => {
          if (!live.hoverOn()) return;
          map.getCanvas().style.cursor = "";
          live.hovered = null;
          live.hover(null);
        });
        e.loaded = true;
        e.onLoad?.();
        e.onLoad = null;
      });

      bind(e);
    }

    init();

    return () => {
      cancelled = true;
      observer?.disconnect();
      unbindGrow?.();
      if (entry) {
        if (persistRef.current) mapShown(persistRef.current, false);
        entry.onLoad = null;
        const c = entry.map.getCenter();
        lastCamera = { center: [c.lng, c.lat], zoom: entry.map.getZoom(), at: Date.now() };
        const key = persistRef.current;
        if (key) {
          // The next route page of this place takes the map over; the page's slot goes without it.
          entry.el.remove();
          keepMap(key, entry);
        } else entry.dispose();
      }
      setCtx(null);
    };
  }, []);

  // Fit when the requested area changes.
  const boundsKey = bounds ? `${bounds.sw.lat},${bounds.sw.lon},${bounds.ne.lat},${bounds.ne.lon}` : "";
  useEffect(() => {
    boundsRef.current = bounds;
    if (!ctx || !bounds) return;
    // The first view appears at once; later changes (another route) glide there.
    // A step map opened after a parking was picked starts centred on it.
    const first = openOnRef.current;
    centredRef.current = !fittedRef.current && !!first;
    // A route pick (focusOnMap with a box) already set the kept map gliding to this route, measured at its full size.
    // The new route page mounts its step a moment before it is the current one, with a smaller box: fitting then
    // zoomed out and the next resize snapped back in, so a route switch jumped where a car park pick (same page, no
    // remount) glides once (Peter, 19 Dec 2026). The pick's glide stands; later resizes keep the frame.
    const picked = adoptedRef.current && !adoptedFitRef.current ? recentFocus(1500) : null;
    adoptedFitRef.current = true;
    if (picked?.fit?.length && !centredRef.current) {
      fittedRef.current = true;
      // Nor any refit right after (the settle below, a width change as the step turns current): their frame differs
      // from the pick's by a little and the map nudged again after gliding (Peter, 19 Dec 2026 12:55).
      holdUntilRef.current = performance.now() + 2000;
    } else if (centredRef.current) centreOn(ctx.map, first!.location, first!.context, bounds, 0);
    // A map kept from the route page before keeps gliding (it may still be on its way to this frame), never snaps.
    else fit(ctx.map, bounds, (fittedRef.current || adoptedRef.current) && !reducedMotion() ? 600 : 0, padRef.current);
    fittedRef.current = true;
    // The slot can still be settling (a wider layout, a gliding start): once it has, size the map to it and frame the
    // area again, unless the visitor already took the map in hand.
    touchedRef.current = false;
    const map = ctx.map;
    const settle = setTimeout(() => {
      if (touchedRef.current || centredRef.current || !boundsRef.current) return;
      map.resize();
      if (performance.now() < holdUntilRef.current) return;
      fit(map, boundsRef.current, 0, padRef.current);
    }, 900);
    return () => clearTimeout(settle);
    // `bounds` is tracked via boundsKey so a new-but-equal object doesn't refit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, boundsKey, refit]);

  // Tracks: dimmed first, then the picked line, other routes thin on top.
  useEffect(() => {
    if (!ctx) return;
    // Other routes go over the picked one as a thin line, so where they share a path both
    // show: a stripe down the middle of it (Peter's pick, 2026-10-27).
    const order: Record<TrackState, number> = { dimmed: 0, selected: 1, normal: 2 };
    const features: GeoJSON.Feature[] = [...tracks]
      .filter((t) => t.points.length >= 2)
      .sort((a, b) => order[a.state] - order[b.state])
      .map((t) => ({
        type: "Feature",
        properties: {
          slug: t.slug,
          color: t.color,
          state: t.state,
          label: t.label ?? "",
          arrows: !!t.arrows,
        },
        geometry: { type: "LineString", coordinates: t.points.map(lngLat) },
      }));
    (ctx.map.getSource("tracks") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });
  }, [ctx, tracks]);

  // Drive leg.
  useEffect(() => {
    if (!ctx) return;
    const data: GeoJSON.FeatureCollection =
      driveLeg && driveLeg.length >= 2
        ? {
            type: "FeatureCollection",
            features: [
              { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: driveLeg.map(lngLat) } },
            ],
          }
        : EMPTY;
    (ctx.map.getSource("drive") as GeoJSONSource | undefined)?.setData(data);
  }, [ctx, driveLeg]);

  // Walk leg.
  useEffect(() => {
    if (!ctx) return;
    const legs = [walkLeg, exitLeg].filter((l): l is [number, number][] => !!l && l.length >= 2);
    const data: GeoJSON.FeatureCollection = legs.length
      ? {
          type: "FeatureCollection",
          features: legs.map((l) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: l.map(lngLat) } })),
        }
      : EMPTY;
    (ctx.map.getSource("walk") as GeoJSONSource | undefined)?.setData(data);
  }, [ctx, walkLeg, exitLeg]);

  // Side trips to the added stops.
  useEffect(() => {
    if (!ctx) return;
    const legs = (sideLegs ?? []).filter((l) => l.points.length >= 2);
    const data: GeoJSON.FeatureCollection = legs.length
      ? {
          type: "FeatureCollection",
          features: legs.map((l) => ({
            type: "Feature",
            properties: { colour: l.colour, id: l.id ?? "" },
            geometry: { type: "LineString", coordinates: l.points.map(lngLat) },
          })),
        }
      : EMPTY;
    (ctx.map.getSource("side") as GeoJSONSource | undefined)?.setData(data);
  }, [ctx, sideLegs]);

  // Markers: HTML elements so they can use the brand's square trail marks.
  useEffect(() => {
    if (!ctx) return;
    const { ml, map } = ctx;
    for (const m of liveRef.current.markers) m.remove();
    // The rebuilt pins' popups start closed.
    for (const id of liveRef.current.markerIds) setPinOpen(id, false);
    // Active last so it sits on top.
    const sorted = [...markers].sort((a, b) => Number(!!a.active) - Number(!!b.active));
    liveRef.current.markerIds = sorted.map((m) => m.id);
    liveRef.current.markers = sorted
      .map((m) => {
        const el = pinElement(
          `${MARKER_CLASS[m.kind]}${m.dimmed ? " mt-pin-dimmed" : ""}${m.active ? " is-active" : ""}`,
          MARKER_GLYPH[m.kind],
          m.title
        );
        if (m.colour) el.style.background = m.colour;
        el.dataset.kind = m.kind;
        // Constant markup from lib/kindIcons.ts and lib/uiIcons.ts, no user data.
        const icon = m.icon ?? MARKER_ICON[m.kind];
        if (icon) el.innerHTML = icon;
        if (m.label) {
          const label = document.createElement("span");
          label.className = `mt-pin-label font-data ${m.labelSide === "left" ? "is-left" : ""}`;
          label.textContent = m.label;
          el.appendChild(label);
        }
        const popup = new ml.Popup({ offset: 14, closeButton: false }).setDOMContent(popupContent(m.title, m.lines, m.action));
        keepPopupInView(map, popup);
        if (isHoverablePin(m.id)) popup.on("open", () => announcePinOpen(m.id));
        if (hover && isHoverablePin(m.id)) {
          popup.on("open", () => setPinOpen(m.id, true));
          popup.on("close", () => setPinOpen(m.id, false));
        }
        const marker = new ml.Marker({ element: el }).setLngLat([m.location.lon, m.location.lat]).setPopup(popup).addTo(map);
        // The pin and its plan row light up together; a real mouse only, as the rows (a tap is no hover).
        if (hover && isHoverablePin(m.id)) {
          el.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && setHoveredPin(m.id));
          el.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && setHoveredPin(null));
          el.addEventListener("click", () => setHoveredPin(null));
        }
        const slug = m.trailSlug;
        const onPick = m.onClick;
        if (slug) el.addEventListener("click", () => onSelectRef.current?.(slug));
        if (onPick) el.addEventListener("click", onPick);
        // MapLibre's own Enter/Space only opens the popup: also pick the trail or parking, as a tap does.
        if (slug || onPick)
          el.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            if (slug) onSelectRef.current?.(slug);
            onPick?.();
          });
        return marker;
      });
    // A pin's time label (the day map) that would run off the map moves to the pin's other side: with the frame tight
    // round the walk (C187), a goal at the map's edge lost its name. Checked again whenever the map moves or resizes.
    const labels = [...map.getContainer().querySelectorAll<HTMLElement>(".mt-pin-label")];
    if (labels.length === 0) return;
    const keepIn = () => {
      const box = map.getContainer().getBoundingClientRect();
      for (const label of labels) {
        const pin = label.parentElement!.getBoundingClientRect();
        const w = label.offsetWidth + 5;
        const roomRight = box.right - pin.right;
        const roomLeft = pin.left - box.left;
        const left = label.dataset.side ? label.dataset.side === "left" : label.classList.contains("is-left");
        label.dataset.side ??= left ? "left" : "right";
        // The side it asked for while it fits there, else the side with more room.
        const want = label.dataset.side === "left" ? roomLeft >= w || roomLeft >= roomRight : !(roomRight >= w || roomRight >= roomLeft);
        label.classList.toggle("is-left", want);
      }
    };
    keepIn();
    map.on("move", keepIn);
    map.on("resize", keepIn);
    return () => {
      map.off("move", keepIn);
      map.off("resize", keepIn);
    };
  }, [ctx, markers, hover]);

  // The pin (and for a stop the side walk to it) of the row the mouse is on. A class on the live element, not
  // the `markers` prop: that would rebuild every pin and close an open popup. Re-applied after a rebuild.
  const globalPin = useHoveredPin();
  const globalOpen = useOpenPins();
  const hoveredPin = hover ? globalPin : null;
  const openPins = hover ? globalOpen : NO_PINS;
  useEffect(() => {
    if (!ctx) return;
    liveRef.current.markerIds.forEach((id, i) => liveRef.current.markers[i]?.getElement().classList.toggle("is-hover", id === hoveredPin || openPins.has(id)));
    const pois = [hoveredPin, ...openPins].filter((id): id is string => !!id && id.startsWith("poi-")).map((id) => id.slice(4));
    for (const layer of ["side-hover-casing", "side-hover-line"])
      if (ctx.map.getLayer(layer)) ctx.map.setFilter(layer, ["in", ["get", "id"], ["literal", pois.length ? pois : [""]]] as FilterSpecification);
  }, [ctx, markers, hoveredPin, openPins, sideLegs]);
  // A map that goes away takes its open popups with it.
  useEffect(() => {
    const live = liveRef;
    return () => {
      for (const id of live.current.markerIds) setPinOpen(id, false);
    };
  }, []);


  // A row in a list below, or a pick in a plan step, asks for its place: bring the map into view, centre on it
  // with the trail in view, open the pin. Only the map of that step answers (the big map answers all).
  useEffect(() => {
    if (!ctx) return;
    const { map } = ctx;
    // `replay`: the request came just before this map mounted; jump there without scrolling or gliding.
    const apply = ({ id, location, scope: asked, context, fit: points }: MapFocus, replay = false) => {
      if (scope && (asked ? asked !== scope : scope !== "places")) return;
      // A route pick fits the line where the map is: the page must not move.
      if (!replay && !points?.length) containerRef.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "nearest" });
      const duration = replay || reducedMotion() ? 0 : 600;
      centredRef.current = !points?.length;
      if (points?.length) {
        const lons = points.map((p) => p.lon);
        const lats = points.map((p) => p.lat);
        // The same padding and zoom limit as the page's own fit, so the next route page lands on this very frame and
        // doesn't jump to correct it (Peter, 19 Dec 2026).
        fit(map, { sw: { lat: Math.min(...lats), lon: Math.min(...lons) }, ne: { lat: Math.max(...lats), lon: Math.max(...lons) } }, duration, padRef.current);
        touchedRef.current = false;
        return;
      }
      for (const m of liveRef.current.markers) if (m.getPopup()?.isOpen()) m.togglePopup();
      const i = id ? liveRef.current.markerIds.indexOf(id) : -1;
      if (i >= 0) map.once("moveend", () => liveRef.current.markers[i]?.togglePopup());
      if (context || asked) centreOn(map, location, context, floorRef.current?.(asked ?? scope) ?? null, duration);
      else map.flyTo({ center: [location.lon, location.lat], zoom: Math.max(map.getZoom(), 15), essential: true, duration });
    };
    const recent = recentFocus(4000);
    // A kept map was there when it was asked: it has already answered.
    if (recent && !adoptedRef.current) apply(recent, true);
    return onMapFocus((target) => apply(target));
  }, [ctx, scope]);

  // The owner's own layer (the day map's walker).
  useEffect(() => {
    if (!ctx || !onMap) return;
    return onMap(ctx.ml, ctx.map) ?? undefined;
  }, [ctx, onMap]);

  // Start pin (typed place) and "you are here" dot (GPS).
  useEffect(() => {
    if (!ctx) return;
    const { ml, map } = ctx;
    for (const m of liveRef.current.userMarkers) m.remove();
    liveRef.current.userMarkers = [];
    if (start?.source === "manual") {
      liveRef.current.userMarkers.push(
        new ml.Marker({ element: pinElement("mt-pin-start", "S", start.label) })
          .setLngLat([start.lon, start.lat])
          .setPopup(new ml.Popup({ offset: 14, closeButton: false }).setDOMContent(popupContent(tr(pageLang(), "Štart"), [tr(pageLang(), start.label)])))
          .addTo(map)
      );
    }
    if (fix) {
      liveRef.current.userMarkers.push(
        new ml.Marker({ element: pinElement("mt-pin-me", "", tr(pageLang(), "Vaša poloha")) }).setLngLat([fix.lon, fix.lat]).addTo(map)
      );
    }
  }, [ctx, fix, start]);

  return <div ref={containerRef} className={className ?? "h-full w-full"} role="region" aria-label={ariaLabel} />;
}
