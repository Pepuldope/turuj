import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getTrip } from "@/lib/tripFiles";
import { pathFileFor } from "@/lib/customRoute";
import { CustomRoute, type CustomPark } from "@/components/CustomRoute";
import { tr, type Lang } from "@/lib/lang";

const load = cache(async (slug: string) => (pathFileFor(slug) ? getTrip(slug) : null));

export async function customRouteMetadata(slug: string, lang: Lang): Promise<Metadata> {
  const trip = await load(slug);
  return {
    title: trip ? tr(lang, "{name} – vlastná trasa", { name: trip.name }) : tr(lang, "Trasa sa nenašla"),
    robots: { index: false },
  };
}

/** "Vlastná trasa": the place's own path map, where the visitor makes a loop through the places they pick (preview: places with a path file). */
export async function CustomRoutePage({ slug }: { slug: string; lang: Lang }) {
  const file = pathFileFor(slug);
  const trip = await load(slug);
  if (!file || !trip) notFound();
  const parks: CustomPark[] = [trip.parking, ...(trip.parking_alternatives ?? [])]
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map((p) => ({ name: p.name, lat: p.location.lat, lon: p.location.lon, walk_m: p.walk_m }));
  const goal = { lat: trip.destination.location.lat, lon: trip.destination.location.lon };
  return <CustomRoute slug={slug} name={trip.name} file={file} parks={parks} goal={goal} />;
}
