import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getTrip } from "@/lib/tripFiles";
import { getClosureRules } from "@/lib/trips";
import { pathFileFor } from "@/lib/customRoute";
import { CustomRoute } from "@/components/CustomRoute";
import { unmappedTrailRules } from "@/lib/customClosures";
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
export async function CustomRoutePage({ slug, lang }: { slug: string; lang: Lang }) {
  const file = pathFileFor(slug);
  const trip = await load(slug);
  if (!file || !trip) notFound();
  // A variant's address (old link): its place's page, where the path map and the saved routes are.
  if (trip.variant_of) redirect(`${lang === "en" ? "/en" : ""}/trasa/${trip.variant_of}/vlastna`);
  const goal = { lat: trip.destination.location.lat, lon: trip.destination.location.lon };
  const suggested = trip.parking ? { lat: trip.parking.location.lat, lon: trip.parking.location.lon } : null;
  // The trip's own routes, for "ready-made routes from here" on the start step (Peter, 23 Dec 2026).
  const routes = (trip.routes ?? [])
    .filter((r) => r.up?.length)
    .map((r) => ({
      slug: r.slug,
      label: r.route_label,
      start: r.start_name,
      min: r.duration_min,
      m: r.distance_m,
      up: r.ascent_m,
      loop: r.up[0][0] === r.up[r.up.length - 1][0] && r.up[0][1] === r.up[r.up.length - 1][1],
      at: { lon: r.up[0][0], lat: r.up[0][1] },
      car: r.parking,
      bus: r.transit,
    }));
  // Every closure rule's dates: the page drops the stretches of the ones in force (the path map lists them per rule).
  const rules = getClosureRules().map((r) => ({ id: r.id, kind: r.kind, starts_on: r.starts_on, ends_on: r.ends_on, verified_on: r.verified_on, reason: r.reason, source_url: r.source_url }));
  // Trail closures the path map cannot draw (a whole valley): the browser checks their dates and shuts the page.
  const whole = unmappedTrailRules(trip.closure_rule_ids, getClosureRules()).map((r) => ({
    id: r.id, kind: r.kind, starts_on: r.starts_on, ends_on: r.ends_on, verified_on: r.verified_on, reason: r.reason,
  }));
  return <CustomRoute slug={slug} name={trip.name} file={file} goal={goal} suggested={suggested} routes={routes} rules={rules} whole={whole} />;
}
