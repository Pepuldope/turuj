import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getDb } from "@/lib/d1";
import { slugOfPath, tripBody } from "@/lib/tripJson";
import { driveDestination, routeWalk, trailDetailFrom, walkFromCar } from "@/lib/data";
import { summaryFromList } from "@/lib/trips";
import { EN_TRIPS_AHEAD } from "@/lib/site";
import { LOOP_SUFFIX, isRound, loopPartner, loopTrip, orderRoutes, sameWalk } from "@/lib/loopRoute";
import type { DestinationKind, RouteBrief, TownDriveFile, TripDetail, TripIndex, TripList, TripSummary } from "@/lib/tripSchema";
import type { TrailDetail } from "@/lib/types";
import type { RouteWalk } from "@/lib/walkFacts";

// The trip files the weekly pipeline writes to public/data (docs/TRIP-DATA.md),
// read on the server. They are static assets, not part of the code bundle, so
// the number of trips doesn't count against Cloudflare's Worker size limit.
// (A trip's own file is pruned from the deploy's assets and read from D1 instead: lib/tripJson.ts.)
// On Cloudflare they come from the ASSETS binding; in local dev, tests and the
// build, from the disk. Server only.

interface AssetsBinding {
  fetch(req: Request): Promise<Response>;
}

// While `next build` prebuilds pages there is no Worker: asking for its bindings
// starts a local stand-in (workerd) per call, and with the town pages built ahead
// those collided on its SQLite files (SQLITE_BUSY, the 21 Oct branch builds).
const building = process.env.NEXT_PHASE === "phase-production-build";

export async function readPublicJson<T>(path: string): Promise<T | null> {
  try {
    if (building) throw new Error("build");
    const { env } = await getCloudflareContext({ async: true });
    const assets = (env as unknown as Record<string, unknown>).ASSETS as AssetsBinding | undefined;
    if (assets) {
      const res = await assets.fetch(new Request(`https://assets.local/${path}`));
      if (res.ok) return (await res.json()) as T;
      // A trip's own file is not a static asset on the live site (C198): the Worker answers it from D1,
      // but this fetch goes straight to the assets, so read the row itself.
      const slug = slugOfPath(`/${path}`);
      const body = slug ? await tripBody(await getDb(), slug) : null;
      if (body) return JSON.parse(body) as T;
    }
  } catch {
    // Not on Cloudflare: read the disk below.
  }
  try {
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    return JSON.parse(await readFile(join(process.cwd(), "public", path), "utf8")) as T;
  } catch {
    return null;
  }
}

const SLUG = /^[a-z0-9-]{1,120}$/;
const EMPTY_INDEX: TripIndex = { version: 1, generated_at: "", osm_data_at: null, attribution: "", trips: [] };

let index: Promise<TripIndex> | null = null;

/** Every trip as a summary. Read once per server instance. */
export function getTripIndex(): Promise<TripIndex> {
  index ??= readPublicJson<TripIndex>("data/trips/index.json").then((i) => {
    if (!i) index = null; // try again next time
    return i ?? EMPTY_INDEX;
  });
  return index;
}

let list: Promise<TripList | null> | null = null;

/** The home list (main routes only), read once per server instance. */
function getList(): Promise<TripList | null> {
  list ??= readPublicJson<TripList>("data/trips/list.json").then((l) => {
    if (!l) list = null; // try again next time
    return l;
  });
  return list;
}

let targets: Promise<{ slugs: string[]; points: [number, number][] }> | null = null;

/** Where each home-list trip's drive ends (its parking, else its start), as the home list measures to it. */
export function getDriveTargets(): Promise<{ slugs: string[]; points: [number, number][] }> {
  targets ??= getList().then((l) => {
    if (!l) targets = null;
    const slugs: string[] = [];
    const points: [number, number][] = [];
    for (const t of l?.trips ?? []) {
      const at = driveDestination(trailDetailFrom(summaryFromList(t)));
      if (!at) continue;
      slugs.push(t.slug);
      points.push([at.lat, at.lon]);
    }
    return { slugs, points };
  });
  return targets;
}

let walks: Promise<Map<string, number>> | null = null;

/**
 * Each trip's walk by car as the trip page counts it (lib/walkFacts.ts, kids pace aside). Built from
 * list.json, which carries where the parking joins the trail; index.json doesn't, and its bare
 * trail times differed from the trip pages (Velká Javorina 1 h 45 vs 35 min).
 */
export function getCarWalks(): Promise<Map<string, number>> {
  walks ??= getList().then((l) => {
    if (!l) walks = null;
    return new Map((l?.trips ?? []).map((t) => [t.slug, walkFromCar(summaryFromList(t))]));
  });
  return walks;
}

export async function getAllTrips(): Promise<TripSummary[]> {
  return (await getTripIndex()).trips;
}

/** Every trip in the shape the pages use, best known first. */
export async function getAllTrails(): Promise<TrailDetail[]> {
  return [...(await getAllTrips())].sort((a, b) => b.rank - a.rank).map(trailDetailFrom);
}

let englishAhead: Promise<Set<string>> | null = null;

/**
 * The trips whose English page is built ahead (the EN_TRIPS_AHEAD best known). Only these are
 * offered to search engines in English: the others would be drawn on each crawler's first visit,
 * which spent the free plan's CPU and page-cache writes (Ahrefs crawl, 2 Nov: 283 server errors).
 */
export function englishTripsAhead(): Promise<Set<string>> {
  englishAhead ??= getAllTrails().then((trails) => new Set(trails.slice(0, EN_TRIPS_AHEAD).map(({ trail }) => trail.slug)));
  return englishAhead;
}

/** Full trip with path, alternatives and POIs, or null for an unknown slug. */
export async function getTrip(slug: string): Promise<TripDetail | null> {
  if (!SLUG.test(slug)) return null;
  return readPublicJson<TripDetail>(`data/trips/${slug}.json`);
}

/**
 * Every trip's slug, main routes and other routes alike, from the files on disk.
 * Build only: the trip pages are drawn ahead from this list (app/trasa/[slug]/page.tsx).
 */
export async function getAllTripSlugs(): Promise<string[]> {
  const { readdir } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const files = await readdir(join(process.cwd(), "public", "data", "trips"));
  return files
    .filter((f) => f.endsWith(".json") && f !== "index.json" && f !== "list.json")
    .map((f) => f.slice(0, -".json".length))
    .filter((slug) => SLUG.test(slug))
    .sort();
}

/**
 * The other routes of every place, as summaries, from data/trip-variants.json.
 * Build only (the sitemap): the file is read from the disk and never imported, so its 4,000 routes
 * stay out of the Worker's code bundle (lib/assetBudget.test.ts).
 */
export async function getTripVariants(): Promise<TripSummary[]> {
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const file = JSON.parse(await readFile(join(process.cwd(), "data", "trip-variants.json"), "utf8")) as { trips: TripSummary[] };
  return file.trips;
}

/**
 * The day each trip's file last changed, `{slug: "YYYY-MM-DD"}`, from data/trip-lastmod.json
 * (pipeline/lastmod.py). Build only, like getTripVariants: read from the disk, never imported.
 */
export async function getTripLastmod(): Promise<Record<string, string>> {
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const file = JSON.parse(await readFile(join(process.cwd(), "data", "trip-lastmod.json"), "utf8")) as { dates: Record<string, string> };
  return file.dates;
}

/** A free-licence photo of a trip's destination from Wikimedia Commons or Mapillary (pipeline/photos.py). */
export interface PlacePhoto {
  url: string;
  w: number;
  h: number;
  author: string;
  license: string;
  /** Link to the licence text, from Commons (older files: none, the page links known CC licences itself). */
  license_url?: string | null;
  page: string;
  /** Where it was found; "mapillary" = a street-level photo kept in public/photos/m/. */
  via?: string;
  /** Set by scripts/fetch-photos.mjs in CI when `url` is a self-hosted copy: the Commons thumbnail it was made from. */
  src?: string;
  /** Set by scripts/share-pics.ts in CI (C207): the generated 1200x630 link-preview picture (photo, logo, kind icon and name), /og/p/<hash>.jpg. */
  share?: string;
}

/** Width of the share image (og:image), one of Wikimedia's standard thumbnail steps (F15). */
const SHARE_W = 1280;

/**
 * The photo for og:image: a Commons thumbnail is re-addressed to the 1280 px step (the stored one is
 * 500 px, too small for share previews). The original's width is not in photos.json (only the 500 px
 * thumb's), so no cap is possible: Commons serves JPEG/PNG requests wider than the file by scaling up
 * (checked: a 402 px original answers 200 at 1280px), and a 1280 px card is what share previews want.
 * A self-hosted copy (/photos/c/, 500 px only) uses its Commons original (`src`) for the 1280 px step.
 * Mapillary and un-thumbnailed Commons URLs are returned as they are. The page's own <img> keeps the 500 px file.
 */
export function shareImage(p: PlacePhoto): { url: string; width: number; height: number } {
  // The generated card (C207) beats the raw photo when CI made one.
  if (p.share) return { url: p.share, width: 1200, height: 630 };
  // Only the 500 px copy is self-hosted (file limit, C196): the share size comes from the Commons original.
  if (p.src && p.url.startsWith("/photos/c/")) p = { ...p, url: p.src };
  const m = /^(https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\/thumb\/.+\/)\d+px-([^/]+)$/.exec(p.url);
  if (p.via === "mapillary" || !m || p.w <= 0 || p.w >= SHARE_W) return { url: p.url, width: p.w, height: p.h };
  return { url: `${m[1]}${SHARE_W}px-${m[2]}`, width: SHARE_W, height: Math.round((p.h * SHARE_W) / p.w) };
}

/** The photo's archive, for the credit line. */
export function photoSource(p: PlacePhoto): string {
  return p.via === "mapillary" ? "Mapillary" : "Wikimedia Commons";
}

let photos: Promise<Record<string, PlacePhoto>> | null = null;

/** Destination photos by OSM id ("node/123"), or "trip/<slug>" for hand-made trips; empty when the file is missing. */
export function getPhotos(): Promise<Record<string, PlacePhoto>> {
  photos ??= readPublicJson<{ photos: Record<string, PlacePhoto> }>("data/photos.json").then((f) => f?.photos ?? {});
  return photos;
}

let photoKeys: Promise<Record<string, string>> | null = null;

/**
 * The photo of a trip's place, by slug (via public/data/photo-keys.json, made before each build); null when none.
 * Another route to the same place (`variantOf` = the place's main slug) shows the place's photo when it has none of
 * its own (Peter, 24 Dec 2026: switching routes on the intro page lost the photo).
 */
export async function getTripPhoto(slug: string, osm?: string | null, variantOf?: string | null): Promise<PlacePhoto | null> {
  photoKeys ??= readPublicJson<Record<string, string>>("data/photo-keys.json").then((f) => f ?? {});
  const all = await getPhotos();
  const keys = await photoKeys;
  const own = all[osm ?? keys[slug] ?? `trip/${slug}`];
  if (own) return own;
  return variantOf ? (all[keys[variantOf] ?? `trip/${variantOf}`] ?? null) : null;
}

/** A no-photo place's terrain for the trip page banner (data/terrain.json, pipeline/terrain.py). */
export interface TerrainBanner {
  kind: DestinationKind;
  /** Three packed skyline layers of the banner window (lib/terrainScene.ts). */
  layers: number[][];
}

type TerrainPlaces = Record<string, { k: DestinationKind; banner: number[][] }>;
let terrain: Promise<TerrainPlaces> | null = null;

/**
 * The banner terrain of a place, by its photos.json key; null when it has none (it has a photo, the weekly terrain
 * job has not seen it yet, or the page is drawn in the Worker). data/terrain.json is NOT a static asset (it would be
 * one more file for the host and a second copy of data the page needs once): it is read from the disk while the pages
 * are built ahead, and a page drawn later in the Worker simply keeps its season picture. Server only.
 */
export async function getTerrainBanner(placeKey: string): Promise<TerrainBanner | null> {
  terrain ??= (async () => {
    try {
      const { readFile } = await import("node:fs/promises");
      const { join } = await import("node:path");
      return (JSON.parse(await readFile(join(process.cwd(), "data", "terrain.json"), "utf8")) as { places: TerrainPlaces }).places;
    } catch {
      return {};
    }
  })();
  const p = (await terrain)[placeKey];
  return p ? { kind: p.k, layers: p.banner } : null;
}

let terrainShare: Promise<Record<string, string>> | null = null;

/**
 * The generated 1200x630 share picture of a no-photo place (scripts/share-pics.ts, data/share-terrain.json, CI only),
 * by the same key as getTerrainBanner; null when there is none. Read from the disk like data/terrain.json. Server only.
 */
export async function getTerrainShare(placeKey: string): Promise<string | null> {
  terrainShare ??= (async () => {
    try {
      const { readFile } = await import("node:fs/promises");
      const { join } = await import("node:path");
      return (JSON.parse(await readFile(join(process.cwd(), "data", "share-terrain.json"), "utf8")) as { pictures: Record<string, string> }).pictures ?? {};
    } catch {
      return {};
    }
  })();
  return (await terrainShare)[placeKey] ?? null;
}

/** Car minutes from one precomputed town to every trip, by slug; empty for an unknown town. */
export async function getTownDrives(townId: string): Promise<TownDriveFile["minutes"]> {
  if (!SLUG.test(townId)) return {};
  return (await readPublicJson<TownDriveFile>(`data/drive/${townId}.json`))?.minutes ?? {};
}

/** The walk from the default parking and stop for each route of a place, as each route's own page counts it. */
export async function getRouteWalks(slugs: string[]): Promise<Record<string, RouteWalk>> {
  const out: Record<string, RouteWalk> = {};
  await Promise.all(
    slugs.map(async (slug) => {
      const trip = slug.endsWith(LOOP_SUFFIX) ? (await getLoop(slug.slice(0, -LOOP_SUFFIX.length)))?.trip : await getTrip(slug);
      if (trip) out[slug] = routeWalk(trailDetailFrom(trip));
    })
  );
  return out;
}

/** The routes to a trip's place, from its own file or its main route's. */
export async function getPlaceRoutes(trip: TripDetail): Promise<RouteBrief[]> {
  return trip.routes ?? (trip.variant_of ? ((await getTrip(trip.variant_of))?.routes ?? []) : []);
}

/** A route walked as a loop, up it and back down another from the same start (lib/loopRoute.ts); null when it has none. */
export async function getLoop(slug: string): Promise<{ trip: TripDetail; back: RouteBrief } | null> {
  const own = await getTrip(slug);
  if (!own || own.route === "okruh") return null;
  const routes = await getPlaceRoutes(own);
  const back = loopPartner(slug, routes);
  const other = back ? await getTrip(back.slug) : null;
  if (!back || !other) return null;
  return { trip: { ...loopTrip(own, other), routes }, back };
}

/**
 * The place's routes, then each loop as a route of its own ("<slug>/okruh"): up one route, back
 * down another from the same start, listed and compared with the rest (Peter, 2026-10-24: loops
 * are new routes from the same spot, not a different way down tucked under the list).
 */
export async function withLoopRoutes(routes: RouteBrief[]): Promise<RouteBrief[]> {
  const pairs = new Set<string>();
  const loops: RouteBrief[] = [];
  for (const r of routes) {
    const back = loopPartner(r.slug, routes);
    if (!back) continue;
    const pair = [r.slug, back.slug].sort().join("|");
    if (pairs.has(pair)) continue;
    pairs.add(pair);
    const loop = await getLoop(r.slug);
    if (!loop) continue;
    const t = loop.trip;
    // The same walk as a loop the place has (its "Prechádzka hore", or one put together already) from another car park: once is enough.
    if ([...routes.filter(isRound), ...loops].some((o) => sameWalk(o.up, t.path))) continue;
    loops.push({
      slug: `${r.slug}${LOOP_SUFFIX}`,
      route_label: loops.length ? `Okruh ${loops.length + 1}` : "Okruh",
      variant_of: r.variant_of ?? r.slug,
      start_name: r.start_name,
      parking: r.parking,
      transit: r.transit,
      duration_min: t.duration_min,
      distance_m: t.distance_m,
      ascent_m: t.ascent_m,
      up: t.path.map(([lon, lat]) => [lon, lat] as [number, number]),
    });
  }
  return orderRoutes([...routes, ...loops]);
}
