import { Here, PageBackLink } from "@/components/CameFrom";
import { JsonLd } from "@/components/JsonLd";
import { PhotoCredits } from "@/components/PhotoCredits";
import { SiteFooter } from "@/components/SiteFooter";
import { SpringTownPicker } from "@/components/SpringTownPicker";
import { TownTile } from "@/components/TownTile";
import { LangLink } from "@/lib/i18n";
import { langPath, tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { absoluteUrl } from "@/lib/site";
import { SPRING_WEEKS, SPRING_YEAR, dayRange } from "@/lib/springHolidays";
import { getSpringTowns } from "@/lib/springTrips";
import { englishTripsAhead } from "@/lib/tripFiles";
import { townFrom } from "@/lib/townNames";

/** The spring-holidays page (C65, design C): trips near your town, photos first, and the dates in one quiet line. */
export async function SpringHolidaysView({ lang }: { lang: Lang }) {
  const towns = await getSpringTowns();
  const offered = lang === "en" ? await englishTripsAhead() : null;
  const relOf = (slug: string) => (offered && !offered.has(slug) ? "nofollow" : undefined);
  const url = absoluteUrl(langPath(lang, "/tipy/jarne-prazdniny"));
  const panels = Object.fromEntries(
    towns.map((town) => [
      town.id,
      <div key={town.id} className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:max-w-3xl lg:gap-x-5">
          {town.tiles.map((tile) => (
            <TownTile key={tile.slug} tile={{ ...tile, kids: false }} lang={lang} townId={town.id} rel={relOf(tile.slug)} />
          ))}
        </div>
        <LangLink href={`/vylety-z/${town.id}`} className="w-fit font-bold text-[var(--accent)] no-underline">
          {tr(lang, "Ďalšie výlety {from}", { from: townFrom(lang, town.id, town.name) })} →
        </LangLink>
      </div>,
    ]),
  );
  const credits = towns.flatMap((t) => t.tiles).filter((t, i, all) => t.photo && all.findIndex((x) => x.slug === t.slug) === i);
  const weeks = SPRING_WEEKS.map((w) => `${dayRange(w.from, w.to)} ${tr(lang, w.kraje)}`).join(" · ");

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-6 md:max-lg:max-w-none md:max-lg:px-6 lg:max-w-4xl lg:gap-7 lg:px-6">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: tr(lang, "Výlety"), item: absoluteUrl(langPath(lang, "/")) },
            { "@type": "ListItem", position: 2, name: tr(lang, "Kam cez jarné prázdniny"), item: url },
          ],
        }}
      />
      <div className="flex items-center justify-between gap-3">
        <PageBackLink />
        <Here label={tr(lang, "Jarné prázdniny")} />
      </div>
      <header className="flex flex-col gap-1.5">
        <h1 className="text-[2.3rem] leading-none font-extrabold tracking-tight lg:text-[2.8rem]">{tr(lang, "Kam cez jarné prázdniny")}</h1>
        <p className="font-medium text-[var(--muted)] lg:text-lg">{tr(lang, "Pekné miesta do hodiny od vás. Zvládnu ich aj deti.")}</p>
      </header>
      <SpringTownPicker towns={towns.map(({ id, name, lat, lon }) => ({ id, name, lat, lon }))} panels={panels} />
      <p className="border-t border-[var(--border)] pt-4 text-[13px] leading-snug text-[var(--muted)]">
        {tr(lang, "Jarné prázdniny {year}:", { year: String(SPRING_YEAR) })} {weeks}.
      </p>
      <PhotoCredits items={credits.map((t) => ({ key: t.slug, name: t.name, photo: t.photo! }))} lang={lang} />
      <SiteFooter wide />
    </main>
  );
}
