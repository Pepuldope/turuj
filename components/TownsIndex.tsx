import { Here, PageBackLink } from "@/components/CameFrom";
import { PhotoCredits } from "@/components/PhotoCredits";
import { SiteFooter } from "@/components/SiteFooter";
import { TownFinder } from "@/components/TownFinder";
import { tripsCount } from "@/lib/format";
import { LangLink } from "@/lib/i18n";
import { tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { photoFocus } from "@/lib/photoFocus";
import { readPublicJson } from "@/lib/tripFiles";
import { BIG_TOWNS, SATELLITE_TOWNS, getTownCards } from "@/lib/townTrips";
import type { TownCard } from "@/lib/townTrips";

type Ring = [number, number][];

/** The map's frame: west, south, east, north. */
const FRAME = [16.75, 47.68, 22.65, 49.66] as const;
/** The latitude squeeze of central Slovakia, cos(48.7°). */
const SQUEEZE = 0.66;
const xOf = (lon: number) => ((lon - FRAME[0]) / (FRAME[2] - FRAME[0])) * 100;
const yOf = (lat: number) => ((FRAME[3] - lat) / (FRAME[3] - FRAME[1])) * 100;
/** Its name would run over Nitra's on the right. */
const NAME_LEFT = ["trnava"];
/** Towns in "Najviac výletov blízko". */
const CLOSE_SHOWN = 6;

const h2 = "text-[1.35rem] leading-tight font-extrabold tracking-tight";

/** Slovakia with a dot per town; the big ones are named. The dots repeat links from the lists below, so only the names are read out. */
function TownMap({ towns, border, lang }: { towns: TownCard[]; border: Ring; lang: Lang }) {
  const H = Math.round((1000 * (FRAME[3] - FRAME[1])) / ((FRAME[2] - FRAME[0]) * SQUEEZE));
  const big = towns.filter((t) => BIG_TOWNS.includes(t.id));
  return (
    <nav aria-label={tr(lang, "Mapa miest")} className="relative w-full" style={{ aspectRatio: `1000 / ${H}` }}>
      <svg viewBox={`0 0 1000 ${H}`} aria-hidden="true" className="absolute inset-0 h-full w-full">
        <path
          d={"M" + border.map(([lon, lat]) => `${(xOf(lon) * 10).toFixed(1)} ${((yOf(lat) * H) / 100).toFixed(1)}`).join("L") + "Z"}
          fill="var(--accent-soft)"
          stroke="var(--accent)"
          strokeOpacity={0.45}
          strokeWidth={3}
          strokeLinejoin="round"
        />
      </svg>
      {towns
        .filter((t) => !big.includes(t))
        .map((t) => (
          <LangLink
            key={t.id}
            href={`/vylety-z/${t.id}`}
            title={t.name}
            tabIndex={-1}
            aria-hidden
            className="absolute grid h-4 w-4 -translate-1/2 place-items-center rounded-full after:h-1.5 after:w-1.5 after:rounded-full after:bg-[var(--accent)] after:opacity-55 hover:z-10 hover:after:h-3 hover:after:w-3 hover:after:opacity-100"
            style={{ left: `${xOf(t.lon)}%`, top: `${yOf(t.lat)}%` }}
          />
        ))}
      {big.map((t) => (
        <LangLink
          key={t.id}
          href={`/vylety-z/${t.id}`}
          className={`absolute flex h-6 -translate-y-1/2 items-center gap-1 text-[12px] font-bold whitespace-nowrap hover:text-[var(--accent)] sm:text-[15px] ${NAME_LEFT.includes(t.id) ? "-translate-x-[calc(100%-5px)] flex-row-reverse" : "-translate-x-[5px]"}`}
          style={{ left: `${xOf(t.lon)}%`, top: `${yOf(t.lat)}%` }}
        >
          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[var(--card-bg)] bg-[var(--accent)]" />
          {t.name}
        </LangLink>
      ))}
    </nav>
  );
}

const nearLine = (t: TownCard, n: number) => t.near.slice(0, n).map((x) => `${x.name} (${x.carMin} min)`).join(", ");

/** /vylety-z: find your town by typing, on the map, by a photo of what is close to it, or in the full list. */
export async function TownsIndex({ lang }: { lang: Lang }) {
  const [towns, shape] = await Promise.all([getTownCards(), readPublicJson<{ geometry: { coordinates: Ring[] } }>("data/map/border.json")]);
  const big = towns.filter((t) => BIG_TOWNS.includes(t.id));
  const rest = towns.filter((t) => !BIG_TOWNS.includes(t.id));
  const close = rest
    .filter((t) => !SATELLITE_TOWNS[t.id])
    .sort((a, b) => b.half - a.half)
    .slice(0, CLOSE_SHOWN);
  const byName = [...rest].sort((a, b) => a.name.localeCompare(b.name, "sk"));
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
      <TownMap towns={towns} border={shape?.geometry.coordinates[0] ?? []} lang={lang} />

      <section className="flex flex-col gap-3">
        <h2 className={h2}>{tr(lang, "Veľké mestá")}</h2>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-5 lg:gap-x-4">
          {big.map((t) => (
            <li key={t.id}>
              <LangLink href={`/vylety-z/${t.id}`} className="group flex flex-col gap-1.5">
                <span className="relative block aspect-[4/3] overflow-hidden rounded-2xl bg-[var(--accent)]">
                  {t.photo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={t.photo.photo.url}
                      alt={t.photo.name}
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
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2.5 pt-5 pb-1.5 text-[12px] font-semibold text-white">{t.photo.name}</span>
                  )}
                </span>
                <span className="flex flex-col">
                  <span className="text-[17px] leading-tight font-extrabold group-hover:text-[var(--accent)]">{t.name}</span>
                  <span className="text-[13px] text-[var(--muted)]">{tr(lang, "{n} do hodiny", { n: tripsCount(t.hour, lang) })}</span>
                </span>
              </LangLink>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-1">
        <h2 className={h2}>{tr(lang, "Najviac výletov blízko")}</h2>
        <p className="text-[13px] text-[var(--muted)]">{tr(lang, "Menšie mestá, z ktorých je to na najviac výletov len pol hodiny autom.")}</p>
        <ul className="grid gap-x-8 lg:grid-cols-2">
          {close.map((t) => (
            <li key={t.id} className="border-b border-[var(--border)]">
              <LangLink href={`/vylety-z/${t.id}`} className="group flex flex-col py-3">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-[17px] font-extrabold group-hover:text-[var(--accent)]">{t.name}</span>
                  <span className="shrink-0 text-[13px] font-semibold">{tripsCount(t.half, lang)}</span>
                </span>
                <span className="text-[13px] leading-snug text-[var(--muted)]">{nearLine(t, 3)}</span>
              </LangLink>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className={h2}>{tr(lang, "Všetky ďalšie mestá")}</h2>
        <details className="details-roll">
          <summary className="cursor-pointer py-1 text-sm font-semibold text-[var(--accent)]">{tr(lang, "Zobraziť zoznam")} ({rest.length})</summary>
          <ul className="mt-1 grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-4">
            {byName.map((t) => (
              <li key={t.id}>
                <LangLink href={`/vylety-z/${t.id}`} className="flex min-h-10 items-center text-[15px] font-semibold hover:text-[var(--accent)]">
                  {t.name}
                </LangLink>
              </li>
            ))}
          </ul>
        </details>
      </section>
      <PhotoCredits items={big.flatMap((t) => (t.photo ? [{ key: t.id, name: t.photo.name, photo: t.photo.photo }] : []))} lang={lang} />
      <SiteFooter wide />
    </main>
  );
}
