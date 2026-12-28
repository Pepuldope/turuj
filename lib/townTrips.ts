import { getAllTrips, getCarWalks, getPhotos, getTownDrives } from "@/lib/tripFiles";
import type { PlacePhoto } from "@/lib/tripFiles";
import { haversineM } from "@/lib/geo";
import { monthDayOf, todayIsoDate, todayMonthDay } from "@/lib/closedToday";
import type { ClosedRange } from "@/lib/closedToday";
import { HOLIDAY_MIN_TILES, HOLIDAY_TILES, fitsHoliday, holidayLeaveBy, holidayShown, holidaySunset, holidayYear } from "@/lib/holidayBlock";
import { wallClock } from "@/lib/zoned";
import { closureRulesFor, getTowns } from "@/lib/trips";
import { closureSpan } from "@/lib/closures";
import type { Closure } from "@/lib/types";
import type { Lang } from "@/lib/lang";
import type { DestinationKind, Town, TripSummary } from "@/lib/tripSchema";

/** How far a town page reaches by car. */
export const TOWN_MAX_MIN = 90;

/** A trip starting this close to the town centre is "in town". */
const IN_TOWN_M = 5000;

/** Tiles per row; the rest are on the map. */
const PER_ROW = 10;
/** At most this many plain links under the rows (a big town has ~600 trips within an hour). */
const MORE_MAX = 400;

/** A town worth a home-page button: at least this many well-known trips within half an hour. */
const KNOWN_TRIPS = 3;
const KNOWN_RANK = 70;
const KNOWN_MIN = 30;

/**
 * Small towns right next to a bigger one, whose page lists nearly the same trips (C40, research
 * register B02; Peter picked "short list" on 21 Nov 2026). Their pages stay for visitors but are
 * noindex,follow and left out of the sitemap, so search engines rank the bigger town's page.
 * Value: the bigger town. Bojnice and Rajecké Teplice are kept on purpose (people stay there on holiday).
 */
export const SATELLITE_TOWNS: Record<string, string> = {
  "nova-dubnica": "dubnica-nad-vahom",
  nemsova: "dubnica-nad-vahom",
  ilava: "dubnica-nad-vahom",
  leopoldov: "hlohovec",
  vrutky: "martin",
  sliac: "zvolen",
  "velky-saris": "presov",
  "krasno-nad-kysucou": "cadca",
  sladkovicovo: "galanta",
  svit: "poprad",
  novaky: "prievidza",
  "liptovsky-hradok": "liptovsky-mikulas",
  podolinec: "spisska-bela",
  gbely: "holic",
};

/** The biggest towns, shown first in the town list. */
export const BIG_TOWNS = ["bratislava", "kosice", "presov", "zilina", "nitra", "banska-bystrica", "trnava", "trencin", "martin", "poprad"];

/** Rows of a town page after "V meste", by what the trip leads to. */
const KIND_ROWS: { title: string; kinds: DestinationKind[] }[] = [
  // Headings in the words people search (research 02 #5, C40); the town only in the first, so it doesn't read as stuffing.
  { title: "Hrady a zrúcaniny v okolí {town}", kinds: ["hrad"] },
  { title: "Túry na vrcholy", kinds: ["vrchol"] },
  { title: "Vyhliadky a rozhľadne", kinds: ["vyhliadka"] },
  { title: "Jaskyne, plesá a vodopády", kinds: ["jaskyna", "pleso", "vodopad", "roklina"] },
];

export interface TownTile {
  slug: string;
  name: string;
  kind: DestinationKind;
  carMin: number;
  walkMin: number;
  kids: boolean;
  photo: PlacePhoto | null;
  /** A closure covers the trip: "1. 11. – 31. 5." or "od … do odvolania" (the page is built once, so the season, not today's state). */
  closedSeason: string | null;
  /** Every closure of the trip as dates, for the browser to compare with today's date (lib/closedToday.ts closedOn). */
  closedRange: ClosedRange[] | null;
  /** Holiday block only: the latest time to leave the town, "13:40" (lib/holidayBlock.ts). */
  leaveBy?: string;
}

/** The rules a tile marks: every yearly one, and one-off ones not over by the day the page is built. */
function tileRules(trip: TripSummary, now: Date) {
  const today = todayIsoDate(now);
  return closureRulesFor(trip).filter((r) => r.kind === "rocna" || r.ends_on >= today);
}

/** The pill's text: the first yearly rule ("1. 11.–31. 5."), else a one-off one ("od 1. 3. 2026 do odvolania"). */
export function closedSeason(trip: TripSummary, lang: Lang = "sk", now: Date = new Date()): string | null {
  const rules = tileRules(trip, now);
  const rule = rules.find((r) => r.kind === "rocna") ?? rules[0];
  return rule ? closureSpan(rule as unknown as Closure, lang) : null;
}

/** Every rule as dates the browser compares with today (lib/closedToday.ts closedOn). */
export function closedRange(trip: TripSummary, now: Date = new Date()): ClosedRange[] | null {
  const ranges = tileRules(trip, now).map((r) => (r.kind === "rocna" ? { from: monthDayOf(r.starts_on), to: monthDayOf(r.ends_on) } : { from: r.starts_on, to: r.ends_on }));
  return ranges.length ? ranges : null;
}

export interface TownRow {
  title: string;
  /** Trips of this kind within reach, more than the row shows. */
  count: number;
  tiles: TownTile[];
}

/** The Christmas-holiday block of a big town's page (lib/holidayBlock.ts). */
export interface TownHoliday {
  tiles: TownTile[];
  /** Sunset in the town on the block's day, "16:01". */
  sunset: string;
}

export interface TownTrips {
  town: Town;
  total: number;
  /** Trips within an hour by car, and how many of them suit kids (title and description). */
  withinHour: number;
  kidsWithinHour: number;
  kidsTotal: number;
  rows: TownRow[];
  /** Null outside the season, for the smaller towns and when too few trips fit. */
  holiday: TownHoliday | null;
  /** The other trips within an hour by car that no row shows, nearest first: plain links at the page's end,
   *  so every trip is a click or two from a town page Google already knows (C255). */
  more: { slug: string; name: string; carMin: number }[];
}

export function getTown(id: string): Town | null {
  return getTowns().find((t) => t.id === id) ?? null;
}

/** Trips within reach of a town by car, best known first, with the drive. */
async function reachable(id: string): Promise<{ trip: TripSummary; carMin: number }[]> {
  const [trips, minutes] = await Promise.all([getAllTrips(), getTownDrives(id)]);
  const out: { trip: TripSummary; carMin: number }[] = [];
  for (const trip of trips) {
    const carMin = minutes[trip.slug];
    if (carMin != null && carMin <= TOWN_MAX_MIN) out.push({ trip, carMin });
  }
  return out.sort((a, b) => b.trip.rank - a.trip.rank);
}

/** A town page: trips in town, then rows by kind and one for kids, as photo tiles. */
export async function getTownTrips(id: string, lang: Lang = "sk"): Promise<TownTrips | null> {
  const town = getTown(id);
  if (!town) return null;
  const [reach, photos, walks] = await Promise.all([reachable(id), getPhotos(), getCarWalks()]);
  const tile = ({ trip, carMin }: { trip: TripSummary; carMin: number }): TownTile => ({
    slug: trip.slug,
    name: trip.name,
    kind: trip.destination.kind,
    carMin,
    // The trip page's walk from its default parking (approach and joins included), not the bare trail.
    walkMin: walks.get(trip.slug) ?? trip.duration_min,
    kids: trip.family_friendly,
    photo: photos[trip.destination.osm ?? `trip/${trip.slug}`] ?? null,
    closedSeason: closedSeason(trip, lang),
    closedRange: closedRange(trip),
  });
  const inTown = reach.filter((r) => haversineM(r.trip.start.location, town.location) <= IN_TOWN_M);
  const outside = reach.filter((r) => !inTown.includes(r));
  const shown = new Set<string>();
  const row = (title: string, list: typeof reach): TownRow => {
    // Photos first within the row (best known first among each), so a row never opens on a blank tile.
    const tiles = list.slice(0, PER_ROW).map(tile).sort((a, b) => Number(!a.photo) - Number(!b.photo));
    for (const t of tiles) shown.add(t.slug);
    return { title, count: list.length, tiles };
  };
  const rows = [
    row("V meste", inTown),
    ...KIND_ROWS.map(({ title, kinds }) => row(title, outside.filter((r) => kinds.includes(r.trip.destination.kind)))),
  ];
  // Kids get their own row of trips not already shown above, so the page doesn't repeat itself.
  const kids = outside.filter((r) => r.trip.family_friendly && r.carMin <= 60);
  rows.push(row("S deťmi do hodiny autom", kids.filter((r) => !shown.has(r.trip.slug))));
  const hour = reach.filter((r) => r.carMin <= 60);
  const more = hour
    .filter((r) => !shown.has(r.trip.slug))
    .sort((a, b) => a.carMin - b.carMin || a.trip.name.localeCompare(b.trip.name, "sk"))
    .slice(0, MORE_MAX)
    .map((r) => ({ slug: r.trip.slug, name: r.trip.name, carMin: r.carMin }));
  return { town, total: reach.length, withinHour: hour.length, kidsWithinHour: hour.filter((r) => r.trip.family_friendly).length, kidsTotal: reach.filter((r) => r.trip.family_friendly).length, rows: rows.filter((r) => r.tiles.length > 0), holiday: holiday(), more };

  /** Short trips with kids for the Christmas holidays, best known first, each with its "leave by" time. */
  function holiday(): TownHoliday | null {
    if (!BIG_TOWNS.includes(town!.id) || !holidayShown(todayMonthDay())) return null;
    const year = holidayYear(wallClock(new Date()));
    const sunset = holidaySunset(year, town!.location);
    if (!sunset) return null;
    const tiles: TownTile[] = [];
    for (const r of reach) {
      const t = tile(r);
      if (!fitsHoliday({ kids: t.kids, kind: t.kind, carMin: t.carMin, walkMin: t.walkMin, maxEleM: r.trip.max_ele_m, hasClosure: r.trip.closure_rule_ids.length > 0 })) continue;
      // One tile per place: a second route to the same goal adds nothing here.
      if (tiles.some((x) => x.name === t.name)) continue;
      const leaveBy = holidayLeaveBy(year, r.trip.start.location, t.carMin, t.walkMin);
      if (!leaveBy) continue;
      tiles.push({ ...t, leaveBy });
      if (tiles.length === HOLIDAY_TILES) break;
    }
    if (tiles.length < HOLIDAY_MIN_TILES) return null;
    return { tiles: tiles.sort((a, b) => Number(!a.photo) - Number(!b.photo)), sunset };
  }
}

/** A town in the A-Z list gets a photo only of a place this close by car and this well known... */
const TOWN_PHOTO_MIN = 25;
const TOWN_PHOTO_RANK = 70;
/** ...and only after this many towns without one. */
const TOWN_PHOTO_GAP = 3;

/** One town on /vylety-z: how much there is around it, the hills it sits by and, for the big towns, a photo. */
export interface TownCard {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Trips within an hour by car. */
  hour: number;
  /** The mountain area most trips within 45 min are in ("Veľká Fatra"); null when none are that close. */
  area: string | null;
  photo: { slug: string; name: string; photo: PlacePhoto } | null;
}

/** Every town for the town list (Peter, 22 Dec 2026: the page was only names; he picked option A). No photo is used twice. */
export async function getTownCards(): Promise<TownCard[]> {
  const photos = await getPhotos();
  const used = new Set<string>();
  // The big towns first, so they get the first pick of photos.
  const big = BIG_TOWNS.flatMap((id) => getTown(id) ?? []);
  const others = getTowns()
    .filter((t) => !BIG_TOWNS.includes(t.id))
    .sort((a, b) => a.name.localeCompare(b.name, "sk"));
  const cards: TownCard[] = [];
  // In the A-Z list only some towns get a photo (Peter, 22 Dec 2026: "a brick wall with some bricks having photos"):
  // a well-known place close by, and never two photo towns in a row.
  let plainSince = TOWN_PHOTO_GAP;
  for (const town of [...big, ...others]) {
    const reach = await reachable(town.id);
    const close = reach.filter((r) => r.carMin <= 45);
    const areas = new Map<string, number>();
    for (const r of close) areas.set(r.trip.region_name, (areas.get(r.trip.region_name) ?? 0) + 1);
    const area = [...areas].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    let photo: TownCard["photo"] = null;
    const isBig = BIG_TOWNS.includes(town.id);
    if (isBig || plainSince >= TOWN_PHOTO_GAP) {
      const pick = (isBig ? close : close.filter((r) => r.carMin <= TOWN_PHOTO_MIN && r.trip.rank >= TOWN_PHOTO_RANK)).find((r) => {
        const p = photos[r.trip.destination.osm ?? `trip/${r.trip.slug}`];
        return p && !used.has(p.url);
      });
      if (pick) {
        const p = photos[pick.trip.destination.osm ?? `trip/${pick.trip.slug}`];
        used.add(p.url);
        photo = { slug: pick.trip.slug, name: pick.trip.name, photo: p };
      }
    }
    if (!isBig) plainSince = photo ? 0 : plainSince + 1;
    cards.push({
      id: town.id,
      name: town.name,
      lat: town.location.lat,
      lon: town.location.lon,
      hour: reach.filter((r) => r.carMin <= 60).length,
      area,
      photo,
    });
  }
  return cards;
}

/** Towns with enough well-known trips close by to earn the home-page button. */
export async function getKnownTownIds(): Promise<string[]> {
  const trips = await getAllTrips();
  const known = trips.filter((t) => t.rank >= KNOWN_RANK).map((t) => t.slug);
  const ids = await Promise.all(
    getTowns().map(async (town) => {
      const minutes = await getTownDrives(town.id);
      return known.filter((slug) => (minutes[slug] ?? Infinity) <= KNOWN_MIN).length >= KNOWN_TRIPS ? town.id : null;
    }),
  );
  return ids.filter((id): id is string => id !== null);
}
