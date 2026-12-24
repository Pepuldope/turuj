import { KindIcon } from "@/components/KindIcon";
import { ScrollRow } from "@/components/ScrollRow";
import { SightOpen } from "@/components/SightOpen";
import { poiIcon, poiLabel } from "@/lib/food";
import { formatDuration, formatDurationShort } from "@/lib/format";
import { routeNameIn, tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { POI_COLOUR, ROUTE_COLOURS } from "@/lib/palette";
import { photoFocus } from "@/lib/photoFocus";
import { photoSource } from "@/lib/tripFiles";
import type { PlacePhoto } from "@/lib/tripFiles";
import type { Poi } from "@/lib/types";
import type { RouteBrief } from "@/lib/tripSchema";

/*
 * The phone trip page's pictures between the text (Peter, 18 Dec 2026, design board "photos, text, map, text, sights"):
 * the routes' colours under the map, a strip of photos of places on the way, and "Na trase uvidíte" cards.
 * Computers show the legend under their map card (TripSheet, since 23 Dec 2026).
 */

/** Which colour on the map is which route: the same colours and order as the map (TripSheet `others`). */
export function RouteLegend({ routes, lang, loopSuffix, full = false }: { routes: RouteBrief[]; lang: Lang; loopSuffix: string; full?: boolean }) {
  const rows = routes
    .map((r, i) => ({ r, colour: ROUTE_COLOURS[i % ROUTE_COLOURS.length] }))
    .filter(({ r }) => !r.slug.endsWith(loopSuffix));
  if (rows.length < 2) return null;
  return (
    <ul data-route-legend className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs text-[var(--muted)]">
      {rows.map(({ r, colour }) => (
        <li key={r.slug} className="flex items-center gap-1.5">
          <i aria-hidden className="h-1 w-4 rounded-full" style={{ background: colour }} />
          <span data-legend-name>{r.route_label ? routeNameIn(lang, r.route_label) : r.start_name}</span>
          <span data-legend-time>
            <span data-legend-dot> · </span>
            {full ? formatDuration(r.duration_min) : formatDurationShort(r.duration_min)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface Sight {
  poi: Poi;
  photo: PlacePhoto | null;
}

/**
 * The best-known places of the trip, at most `max`, with their photo when photos.json has one. The goal itself is left
 * out (the page's big photo is the goal's) and so are places with the same name twice.
 */
export function pickSights(pois: Poi[], osmOf: (p: Poi) => string | null, photos: Record<string, PlacePhoto>, goalName: string, max = 8): Sight[] {
  const seen = new Set([goalName.toLowerCase()]);
  const out: Sight[] = [];
  for (const p of [...pois].sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0))) {
    const key = p.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const osm = osmOf(p);
    out.push({ poi: p, photo: (osm && photos[osm]) || null });
    if (out.length >= max) break;
  }
  return out;
}

/** Photos of places on the way, side by side; nothing when no place has one. */
export function SightPhotos({ sights, lang }: { sights: Sight[]; lang: Lang }) {
  const shown = sights.filter((s) => s.photo);
  if (shown.length === 0) return null;
  return (
    <ScrollRow>
    <div data-sight-photos className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
      {shown.map(({ poi, photo }) => (
        <figure key={poi.id} className="relative m-0 h-[150px] w-[220px] shrink-0 snap-start overflow-hidden rounded-xl bg-[var(--card-bg)]">
          {/* eslint-disable-next-line @next/next/no-img-element -- small Commons thumbnails, as the page's main photo */}
          <img src={photo!.url} alt={poi.name} loading="lazy" decoding="async" width={photo!.w} height={photo!.h} style={{ objectPosition: photoFocus(photo!.url) }} className="h-full w-full object-cover text-transparent" />
          <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-2.5 pt-6 pb-1.5 text-white">
            <span className="block text-[13px] font-bold leading-tight">{poi.name}</span>
            <a href={photo!.page} target="_blank" rel="noopener" className="block truncate text-[10px] opacity-80">
              {tr(lang, "Foto")}: {photo!.author ? `${photo!.author}, ` : ""}
              {photo!.license}, {photoSource(photo!)}
            </a>
          </figcaption>
        </figure>
      ))}
    </div>
    </ScrollRow>
  );
}

/** "Na trase uvidíte": a row of cards, one per place, with where it is (on the walk, or the side trip's minutes). A tap opens the stops step with the place on its map. */
export function SightCards({ sights, lang }: { sights: Sight[]; lang: Lang }) {
  if (sights.length === 0) return null;
  return (
    <section data-sights aria-label={tr(lang, "Na trase uvidíte")} className="flex flex-col gap-2">
      <h2 className="text-lg font-extrabold">{tr(lang, "Na trase uvidíte")}</h2>
      {/* The cards are buttons, so the row has things to focus (axe scrollable-region-focusable, night test 23 Dec 2026). */}
      <ScrollRow>
      <ul aria-label={tr(lang, "Na trase uvidíte")} className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {sights.map(({ poi }) => (
          <li key={poi.id} className="flex w-[140px] shrink-0 snap-start">
            <SightOpen
              poi={poi}
              className="flex w-full cursor-pointer flex-col gap-1.5 rounded-xl border border-[var(--card-edge)] bg-[var(--card-bg)] p-3 text-left transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <KindIcon kind={poiIcon(poi)} colour={POI_COLOUR[poi.kind]} size={36} />
              <span className="line-clamp-2 text-sm font-bold leading-tight">{poi.name}</span>
              <span className="text-xs text-[var(--muted)]">{tr(lang, poiLabel(poi))}</span>
              <span className={`mt-auto text-xs font-bold ${poi.detour_min ? "text-[var(--warn)]" : "text-[var(--ok)]"}`}>
                {poi.detour_min ? tr(lang, "odbočka +{n} min", { n: poi.detour_min }) : tr(lang, "na trase")}
              </span>
            </SightOpen>
          </li>
        ))}
      </ul>
      </ScrollRow>
    </section>
  );
}
