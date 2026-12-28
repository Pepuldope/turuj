import { getAllTrips, getCarWalks, getPhotos, getTownDrives } from "@/lib/tripFiles";
import { getTowns } from "@/lib/trips";
import { SPRING_TILES, SPRING_TOWNS, fitsSpring } from "@/lib/springHolidays";
import type { TownTile } from "@/lib/townTrips";

export interface SpringTown {
  id: string;
  name: string;
  lat: number;
  lon: number;
  tiles: TownTile[];
}

/** For each town of the spring-holidays page: the best known trips that fit (lib/springHolidays.ts), one per place, photos first. */
export async function getSpringTowns(): Promise<SpringTown[]> {
  const [trips, photos, walks] = await Promise.all([getAllTrips(), getPhotos(), getCarWalks()]);
  const byRank = [...trips].sort((a, b) => b.rank - a.rank);
  const towns = getTowns();
  const out: SpringTown[] = [];
  for (const id of SPRING_TOWNS) {
    const town = towns.find((t) => t.id === id);
    if (!town) continue;
    const drives = await getTownDrives(id);
    const tiles: TownTile[] = [];
    for (const trip of byRank) {
      const carMin = drives[trip.slug];
      if (carMin == null) continue;
      const walkMin = walks.get(trip.slug) ?? trip.duration_min;
      const kind = trip.destination.kind;
      if (!fitsSpring({ kids: trip.family_friendly, kind, carMin, walkMin, maxEleM: trip.max_ele_m, hasClosure: trip.closure_rule_ids.length > 0 })) continue;
      if (tiles.some((t) => t.name === trip.name)) continue;
      tiles.push({
        slug: trip.slug,
        name: trip.name,
        kind,
        carMin,
        walkMin,
        kids: true,
        photo: photos[trip.destination.osm ?? `trip/${trip.slug}`] ?? null,
        closedSeason: null,
        closedRange: null,
      });
      if (tiles.length === SPRING_TILES + 2) break;
    }
    // Two spare picks, so a town can show six with photos when its best known two have none.
    const shown = [...tiles].sort((a, b) => Number(!a.photo) - Number(!b.photo)).slice(0, SPRING_TILES);
    out.push({ id, name: town.name, lat: town.location.lat, lon: town.location.lon, tiles: shown });
  }
  return out;
}
