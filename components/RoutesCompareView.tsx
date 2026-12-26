import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { cache } from "react";
import { getRouteWalks, getTrip, withLoopRoutes } from "@/lib/tripFiles";
import { UiIcon } from "@/components/UiIcon";
import { RouteCompare } from "@/components/RouteCompare";
import { langPath, tr } from "@/lib/lang";
import { isNearGuess, redirectTarget } from "@/lib/slugRedirects";
import type { Lang } from "@/lib/lang";

const loadTrip = cache((slug: string) => getTrip(slug));

export async function compareMetadata(slug: string, lang: Lang): Promise<Metadata> {
  const trip = await loadTrip(slug);
  return {
    title: trip ? tr(lang, "Cesty k cieľu: {name}", { name: trip.destination.name }) : tr(lang, "Trasa sa nenašla"),
    // The same routes as the trip pages: those are the ones to find in search.
    robots: { index: false },
  };
}

/** Every route to one place on one map, side by side, to pick from. */
export async function RoutesCompareView({ slug, lang }: { slug: string; lang: Lang }) {
  const trip = await loadTrip(slug);
  if (!trip) {
    // A retired trip (data/slug-redirects.json): its target's trip page, not a comparison.
    const moved = redirectTarget(slug);
    if (moved && (await loadTrip(moved))) (isNearGuess(slug) ? redirect : permanentRedirect)(langPath(lang, `/trasa/${moved}`));
    notFound();
  }
  const base = trip.routes ?? [];
  if (base.length < 2) permanentRedirect(langPath(lang, `/trasa/${slug}`));
  // Loops are compared with the rest, each as its own route (Peter, 2026-10-24).
  const routes = await withLoopRoutes(base);
  const walks = await getRouteWalks(routes.map((r) => r.slug));

  return (
    <main className="flex flex-1 flex-col lg:h-dvh lg:flex-none lg:flex-row lg:overflow-hidden">
      <RouteCompare slug={slug} destination={trip.destination.name} goal={trip.destination.location} routes={routes} walks={walks}>
        <nav
          aria-label={tr(lang, "Navigácia")}
          // Room on the right for the site's account and menu buttons, which float over this row on phones
          // and tablets (device check, 26 Dec 2026: the title ran under them at 360 px).
          className="mt-[env(safe-area-inset-top)] flex items-center gap-3 pr-[100px] lg:mt-0 lg:pr-0"
        >
          <Link
            // Back to the route step it came from, not the trip's intro page (Peter, 23 Dec 2026).
            href={langPath(lang, `/trasa/${slug}#krok-1`)}
            className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--card-bg)] px-3 py-1.5 text-sm font-semibold"
          >
            <UiIcon name="back" size={15} />
            {tr(lang, "Späť")}
          </Link>
          <h1 className="text-xl font-extrabold tracking-tight">{tr(lang, "Cesty k cieľu: {name}", { name: trip.destination.name })}</h1>
        </nav>
      </RouteCompare>
    </main>
  );
}
