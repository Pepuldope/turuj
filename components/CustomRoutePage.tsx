import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getTrip } from "@/lib/tripFiles";
import { pathFileFor } from "@/lib/customRoute";
import { CustomRoute } from "@/components/CustomRoute";
import { tr, type Lang } from "@/lib/lang";

const load = cache(async (slug: string) => (pathFileFor(slug) ? getTrip(slug) : null));

export async function customRouteMetadata(slug: string, lang: Lang): Promise<Metadata> {
  const trip = await load(slug);
  return {
    title: trip ? tr(lang, "{name} – vlastná trasa", { name: trip.name }) : tr(lang, "Trasa sa nenašla"),
    robots: { index: false },
  };
}

/** "Vlastná trasa": where to start, then the place's own path map to make a loop on (preview: places with a path file). */
export async function CustomRoutePage({ slug }: { slug: string; lang: Lang }) {
  const file = pathFileFor(slug);
  const trip = await load(slug);
  if (!file || !trip) notFound();
  const goal = { lat: trip.destination.location.lat, lon: trip.destination.location.lon };
  const suggested = trip.parking ? { lat: trip.parking.location.lat, lon: trip.parking.location.lon } : null;
  return <CustomRoute slug={slug} name={trip.name} file={file} goal={goal} suggested={suggested} />;
}
