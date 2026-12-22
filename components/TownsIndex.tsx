import { Here, PageBackLink } from "@/components/CameFrom";
import { PhotoCredits } from "@/components/PhotoCredits";
import { SiteFooter } from "@/components/SiteFooter";
import { TownFinder } from "@/components/TownFinder";
import { tripsCount } from "@/lib/format";
import { LangLink } from "@/lib/i18n";
import { tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { photoFocus } from "@/lib/photoFocus";
import { BIG_TOWNS, getTownCards } from "@/lib/townTrips";
import type { TownCard } from "@/lib/townTrips";

const h2 = "text-[1.35rem] leading-tight font-extrabold tracking-tight";

/** The other towns by first letter ("Č" and "Š" are letters of their own in Slovak). */
function byLetter(towns: TownCard[]): { letter: string; anchor: string; towns: TownCard[] }[] {
  const groups: { letter: string; anchor: string; towns: TownCard[] }[] = [];
  for (const t of [...towns].sort((a, b) => a.name.localeCompare(b.name, "sk"))) {
    const letter = t.name.charAt(0).toLocaleUpperCase("sk");
    const last = groups.at(-1);
    if (last?.letter === letter) last.towns.push(t);
    // "c" and "c-2" for C and Č: an id with only ASCII letters.
    else groups.push({ letter, anchor: letter.normalize("NFD").charAt(0).toLowerCase() + (/[\u0300-\u036f]/.test(letter.normalize("NFD")) ? "-2" : ""), towns: [t] });
  }
  return groups;
}

/** /vylety-z: find your town by typing, on the map, by a photo of what is close to it, or in the full list. */
export async function TownsIndex({ lang }: { lang: Lang }) {
  const towns = await getTownCards();
  const big = towns.filter((t) => BIG_TOWNS.includes(t.id));
  const rest = towns.filter((t) => !BIG_TOWNS.includes(t.id));
  const letters = byLetter(rest);
  const most = Math.max(1, ...rest.map((t) => t.hour));
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-6 lg:max-w-4xl lg:gap-8 lg:px-6">
      <div className="flex items-center justify-between gap-3">
        <PageBackLink />
        <Here label={tr(lang, "Výlety z miest")} />
      </div>
      <header className="flex flex-col gap-1">
        <h1 className="text-[2.3rem] leading-none font-extrabold tracking-tight">{tr(lang, "Výlety z miest")}</h1>
        <p className="font-medium text-[var(--muted)]">{tr(lang, "Vyberte mesto a uvidíte, kam sa z neho dostanete do hodiny a pol autom.")}</p>
      </header>
      <TownFinder towns={towns.map((t) => ({ id: t.id, name: t.name, location: { lat: t.lat, lon: t.lon }, hour: t.hour }))} />

      <section className="flex flex-col gap-3">
        <h2 className={h2}>{tr(lang, "Veľké mestá")}</h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {big.map((t) => (
            <li key={t.id}>
              <LangLink href={`/vylety-z/${t.id}`} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] hover:border-[var(--accent)]">
                <span className="relative block aspect-[3/2] overflow-hidden bg-[var(--accent-soft)]">
                  {t.photo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={t.photo.photo.url}
                      alt=""
                      width={t.photo.photo.w}
                      height={t.photo.photo.h}
                      loading="lazy"
                      decoding="async"
                      crossOrigin="anonymous"
                      referrerPolicy="no-referrer"
                      style={{ objectPosition: photoFocus(t.photo.photo.url) }}
                      className="absolute inset-0 h-full w-full object-cover transition-transform group-hover:scale-105 motion-reduce:transition-none"
                    />
                  )}
                  {t.photo && (
                    <span className="absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-full bg-[#14233b]/85 px-2 py-0.5 text-[12px] font-semibold text-white">{t.photo.name}</span>
                  )}
                </span>
                <span className="flex flex-col px-3 pt-2 pb-3">
                  <span className="text-[17px] leading-tight font-extrabold group-hover:text-[var(--accent)]">{t.name}</span>
                  <span className="text-[13px] text-[var(--muted)]">{tr(lang, "{n} do hodiny", { n: tripsCount(t.hour, lang) })}</span>
                </span>
              </LangLink>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className={h2}>{tr(lang, "Všetky ďalšie mestá")}</h2>
          <span className="shrink-0 text-[13px] text-[var(--muted)]">{tr(lang, "výlety do 1 h")}</span>
        </div>
        <nav aria-label={tr(lang, "Mestá podľa písmena")} className="flex flex-wrap gap-1">
          {letters.map((g) => (
            <a
              key={g.letter}
              href={`#mesta-${g.anchor}`}
              className="font-data grid h-9 w-9 place-items-center rounded-lg border border-[var(--border)] bg-[var(--card-bg)] text-[16px] text-[var(--accent)] hover:border-[var(--accent)]"
            >
              {g.letter}
            </a>
          ))}
        </nav>
        <div className="flex flex-col gap-3">
          {letters.map((g) => (
            <div key={g.letter} id={`mesta-${g.anchor}`} className="flex scroll-mt-20 flex-col gap-1">
              <h3 className="font-data text-[15px] tracking-wider text-[var(--accent)]">{g.letter}</h3>
              <ul className="grid overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] sm:grid-cols-2 lg:grid-cols-3">
                {g.towns.map((t) => (
                  <li key={t.id} className="-mt-px border-t border-[var(--segment-bg)] sm:-ml-px sm:border-l">
                    <LangLink href={`/vylety-z/${t.id}`} className="group flex min-h-13 items-center gap-3 px-3.5 py-1.5 hover:bg-[var(--background)]">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-[16px] leading-tight font-semibold group-hover:text-[var(--accent)]">{t.name}</span>
                        {t.area && <span className="truncate text-[12px] text-[var(--muted)]">{t.area}</span>}
                      </span>
                      <span className="flex w-16 shrink-0 flex-col items-end gap-1" title={tripsCount(t.hour, lang)}>
                        <span className="font-data text-[18px] leading-none">{t.hour}</span>
                        <span aria-hidden className="block h-1.5 w-16 overflow-hidden rounded-full bg-[var(--accent-soft)]">
                          <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(6, Math.round((100 * t.hour) / most))}%` }} />
                        </span>
                      </span>
                    </LangLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
      <PhotoCredits items={big.flatMap((t) => (t.photo ? [{ key: t.id, name: t.photo.name, photo: t.photo.photo }] : []))} lang={lang} />
      <SiteFooter wide />
    </main>
  );
}
