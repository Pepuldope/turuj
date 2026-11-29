// The names people type into Google, for places whose map name (OpenStreetMap) is not one (29 Nov 2026).
// Example: the famous Bradlo with Štefánik's tomb is "Mohyla generála Milana Rastislava Štefánika" on the
// map, and our page called "Bradlo" was a 537 m hill near Trebichava, so "túra na Bradlo" found neither.
// Only the trip page and its search-result title use these; the map name stays as schema.org alternateName.
import names from "@/data/search-names.json";

interface SearchName {
  name: string;
  osm: string;
}

const table = names as unknown as Record<string, SearchName | string>;

/** The searched name for this trip's place, or null when the map name is the one people use. */
export function searchName(slug: string): SearchName | null {
  const entry = slug.startsWith("_") ? null : table[slug];
  return entry && typeof entry === "object" ? entry : null;
}

/** The trip with its place named as people search it (the map name moves to `name_osm`). */
export function withSearchName<T extends { slug: string; name: string }>(trip: T): T & { name_osm?: string } {
  const s = searchName(trip.slug);
  return s && s.name !== trip.name ? { ...trip, name: s.name, name_osm: trip.name } : trip;
}
