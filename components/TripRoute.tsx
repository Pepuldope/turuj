import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { cache } from "react";
import { routeWalk, trailDetailFrom } from "@/lib/data";
import { pickWalk } from "@/lib/walkFacts";
import { getTripLive } from "@/lib/tripDb";
import { englishTripsAhead, getTerrainShare, getTripPhoto, shareImage } from "@/lib/tripFiles";
import { terrainKeyOf } from "@/lib/terrainScene";
import { formatDistance, formatDuration } from "@/lib/format";
import { TripSheet } from "@/components/TripSheet";
import { pageMetadata } from "@/lib/seo";
import { metaDescription } from "@/lib/describeSk";
import { langPath, tr } from "@/lib/lang";
import { isNearGuess, redirectTarget } from "@/lib/slugRedirects";
import { getAllTrips } from "@/lib/tripFiles";
import { isIndexedVariant, variantHeading } from "@/lib/variantTitles";
import { hikeDirection } from "@/lib/tripAnswers";
import { withSearchName } from "@/lib/searchNames";
import type { DestinationKind } from "@/lib/tripSchema";
import type { Lang } from "@/lib/lang";

/** One database read per request, shared by the metadata and the page. */
const loadTrip = cache(async (slug: string) => {
  const { trip: found } = await getTripLive(slug);
  // The place named as people search it (lib/searchNames.ts): page, title and description alike.
  const trip = found ? withSearchName(found) : null;
  return trip ? { trip, detail: trailDetailFrom(trip) } : null;
});

export async function tripMetadata(slug: string, lang: Lang): Promise<Metadata> {
  const loaded = await loadTrip(slug);
  const detail = loaded?.detail;
  if (!loaded || !detail) return { title: tr(lang, "Trasa sa nenašla"), robots: { index: false } };
  const { trail } = detail;
  const { trip } = loaded;
  const photo = await getTripPhoto(trail.slug, trip.destination.osm, trip.variant_of);
  // No photo: the drawn terrain card, when the share-pics job made one for this place.
  const terrainShare = photo ? null : await getTerrainShare(terrainKeyOf({ destination: trip.destination, variant_of: trip.variant_of, slug: trail.slug }));
  // The same walk as the page's facts (from the default parking), so search results don't show another number.
  const w = pickWalk(routeWalk(detail), false, detail.parkingLots.length > 0);
  // One distance for the title and the description: the walk the page shows, not the bare trail's.
  const km = formatDistance(w?.m ?? trail.distance_m, lang);
  const facts = tr(lang, "{km}, +{up} m, {t} chôdze", { km, up: w?.ascentM ?? trail.ascent_m, t: formatDuration(w?.min ?? trail.duration_min) });
  return pageMetadata({
    // Most places have several routes, one page each: the other routes' pages carry their start in
    // the title, so search results tell them apart (6,200 of 6,466 pages shared a title before).
    // The main page is titled with the words people type: "túra na Kriváň, koľko trvá, kde parkovať"
    // (C42, Peter 2026-11-06), the tail shortened until it fits 60 characters.
    title: fitTitle(
      trip.variant_of && lang === "sk" && isIndexedVariant(trip, await getAllTrips())
        ? variantHeading(trail.name, trip.start.name, km).titles
        : trip.variant_of
        ? [
            tr(lang, "{name} zo štartu {start} ({km}) – výlet", { name: trail.name, start: trip.start.name, km }),
            tr(lang, "{name} zo štartu {start} ({km})", { name: trail.name, start: trip.start.name, km }),
          ]
        : mainTitles(lang, trail.name, trip.destination.kind)
    ),
    description:
      lang === "sk"
        ? metaDescription(trip, facts)
        : tr(lang, "{name}: {facts}. Kde zaparkovať, kedy najneskôr vyraziť a stihnúť návrat za svetla.", { name: trail.name, facts }),
    path: `/trasa/${trail.slug}`,
    // The title is complete as written (the " | Túruj" is part of it where it fits): place names are long
    // (Ahrefs 2 Nov: 999 titles over its 60-character mark).
    absoluteTitle: true,
    lang,
    english: (await englishTripsAhead()).has(trail.slug),
    // Shared links and search results show the place itself when Commons has a photo of it.
    ...(photo
      ? { image: { ...shareImage(photo), alt: trail.name } }
      : terrainShare
        ? { image: { url: terrainShare, width: 1200, height: 630, alt: trail.name } }
        : {}),
  });
}

const MAX_TITLE = 60;

/** "Túra na Kriváň: koľko trvá, kde parkovať | Túruj", longest first; a name we cannot put in the accusative gets "{name}: túra, …". */
export function mainTitles(lang: Lang, name: string, kind: DestinationKind): string[] {
  if (lang === "en") return [`${name} hike: how long, where to park, closures`, `${name} hike: how long, where to park`, `${name} hike: how long`, `${name} hike`];
  const to = hikeDirection(lang, name, kind);
  return to
    ? [`Túra ${to}: koľko trvá, kde parkovať | Túruj`, `Túra ${to}: koľko trvá | Túruj`, `Túra ${to} | Túruj`]
    : [`${name}: túra, koľko trvá, kde parkovať | Túruj`, `${name}: túra, koľko trvá | Túruj`, `${name}: túra | Túruj`, `${name} | Túruj`];
}

/** The first title that fits search results' width, else the shortest (the last). */
function fitTitle(candidates: string[]): string {
  return candidates.find((t) => t.length <= MAX_TITLE) ?? candidates[candidates.length - 1];
}

function plainSlug(slug: string): string {
  let s = slug;
  try {
    s = decodeURIComponent(slug);
  } catch {
    // Not encoded.
  }
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The trip page (app/trasa/[slug] and app/en/trasa/[slug]). */
export async function TripRoute({ slug, lang }: { slug: string; lang: Lang }) {
  const loaded = await loadTrip(slug);
  if (!loaded) {
    // A renamed or retired trip (data/slug-redirects.json): only to a trip that exists, never to a 404.
    const moved = redirectTarget(slug);
    if (moved && (await loadTrip(moved))) (isNearGuess(slug) ? redirect : permanentRedirect)(langPath(lang, `/trasa/${moved}`));
    // A typed or pasted name ("Kriváň", "velky choc") still finds the trip.
    const plain = plainSlug(slug);
    if (plain !== slug && (await loadTrip(plain))) permanentRedirect(langPath(lang, `/trasa/${plain}`));
    notFound();
  }
  const { trip, detail } = loaded;
  return <TripSheet trip={trip} detail={detail} lang={lang} />;
}
