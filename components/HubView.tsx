import Link from "next/link";
import { notFound } from "next/navigation";
import { InfoPage } from "@/components/InfoPage";
import { JsonLd } from "@/components/JsonLd";
import { getAllTrips } from "@/lib/tripFiles";
import { DIFFICULTY_LABEL, formatDistance, formatDurationShort } from "@/lib/format";
import { HUB_MAX, HUB_SHOWN, REGION_IN, THEMES, buildHubs, hubTitle, tripsWord, type Hub } from "@/lib/hubs";
import { absoluteUrl } from "@/lib/site";
import { pageMetadata } from "@/lib/seo";
import type { TripSummary } from "@/lib/tripSchema";

let cached: Promise<Hub[]> | null = null;
/** Built once per build: the pages are static (generateStaticParams), so the Worker never runs this. */
export function allHubs(): Promise<Hub[]> {
  cached ??= getAllTrips().then(buildHubs);
  return cached;
}

export async function findHub(path: string): Promise<Hub | undefined> {
  return (await allHubs()).find((h) => h.path === path);
}

const names = (ts: TripSummary[], n: number) => ts.slice(0, n).map((t) => t.name).join(", ");

/** The first lines: how many, the best known, and how many fit kids, beginners or the bus. Unique for each hub. */
function intro(h: Hub): string {
  const n = h.trips.length;
  const kids = h.trips.filter((t) => t.family_friendly).length;
  const easy = h.trips.filter((t) => t.difficulty === "lahka").length;
  const bus = h.trips.filter((t) => t.transit != null).length;
  const parts = [`${tripsWord(n)} na jeden deň${h.theme ? ". " + h.theme.about : "."}`, `Najznámejšie: ${names(h.trips, 4)}.`];
  const facts = [
    !h.theme || h.theme.id !== "s-detmi" ? `${kids} s deťmi` : null,
    !h.theme || h.theme.id !== "lahke-tury" ? `${easy} ľahkých` : null,
    !h.theme || h.theme.id !== "autobusom-a-vlakom" ? `${bus} so štartom pri zastávke` : null,
  ].filter(Boolean);
  if (facts.length) parts.push(`Z nich ${facts.join(", ")}.`);
  return parts.join(" ");
}

export async function hubMetadata(path: string) {
  const h = await findHub(path);
  if (!h) return { title: "Stránka sa nenašla", robots: { index: false } };
  const title = hubTitle(h);
  return pageMetadata({
    title: `${title}: ${tripsWord(h.trips.length)} na jeden deň`,
    description: `${title}: ${names(h.trips, 3)} a ďalšie. Čas, dĺžka, stúpanie, parkovanie a spoje pre každý výlet.`.slice(0, 158),
    path: h.path,
    english: false,
  });
}

const chip = "rounded-full border border-[var(--border)] bg-[var(--card-bg)] px-3 py-1.5 !no-underline !text-[var(--foreground)] hover:border-[var(--accent)]";

function Row({ t, showRegion }: { t: TripSummary; showRegion: boolean }) {
  const facts = [
    showRegion ? t.region_name : null,
    formatDurationShort(t.duration_min),
    formatDistance(t.distance_m),
    t.ascent_m > 0 ? `↑ ${t.ascent_m} m` : null,
    DIFFICULTY_LABEL[t.difficulty].toLowerCase(),
    t.family_friendly ? "s deťmi" : null,
    t.transit ? "bus/vlak" : null,
  ].filter(Boolean);
  return (
    <li className="!mt-0 border-b border-[var(--border)] py-2 last:border-0">
      <Link href={`/trasa/${t.slug}`} className="font-semibold">
        {t.name}
      </Link>
      <span className="block text-[13px] text-[var(--muted)]">{facts.join(" · ")}</span>
    </li>
  );
}

/** A hub page: a short intro, the trips as plain links, then the neighbouring hubs. */
export async function HubView({ path }: { path: string }) {
  const hubs = await allHubs();
  const h = hubs.find((x) => x.path === path);
  if (!h) notFound();
  const title = hubTitle(h);
  const list = h.trips.slice(0, HUB_MAX);
  const shown = list.slice(0, HUB_SHOWN);
  const rest = list.slice(HUB_SHOWN);
  const showRegion = !h.region;
  // Neighbours: in a region its themes (or the region itself); nationwide, the same theme by region.
  const sameRegion = h.region ? hubs.filter((x) => x.region === h.region && x !== h) : [];
  const sameTheme = h.theme ? hubs.filter((x) => x.theme === h.theme && x.region && x !== h) : [];
  const nationwide = h.theme && h.region ? hubs.find((x) => x.theme === h.theme && !x.region) : undefined;
  const label = (x: Hub) => (x.theme && x.region && x.region === h.region ? x.theme.title : x.region ? (x.regionName ?? "") : hubTitle(x));
  const crumbs = [
    { name: "Výlety", path: "/vylety" },
    ...(h.region && h.theme ? [{ name: h.regionName ?? "", path: `/vylety/${h.region}` }] : []),
    { name: title, path: h.path },
  ];
  return (
    <InfoPage title={title} intro={intro(h)}>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "ItemList",
              name: title,
              numberOfItems: list.length,
              itemListElement: shown.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: absoluteUrl(`/trasa/${t.slug}`), name: t.name })),
            },
            {
              "@type": "BreadcrumbList",
              itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: absoluteUrl(c.path) })),
            },
          ],
        }}
      />
      <ul className="!list-none !pl-0">
        {shown.map((t) => (
          <Row key={t.slug} t={t} showRegion={showRegion} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">Ďalšie ({rest.length})</summary>
          <ul className="!list-none !pl-0">
            {rest.map((t) => (
              <Row key={t.slug} t={t} showRegion={showRegion} />
            ))}
          </ul>
        </details>
      )}
      {h.trips.length > list.length && <p>Zoznam ukazuje {HUB_MAX} najznámejších. Ďalšie nájdete po pohoriach nižšie.</p>}
      {sameRegion.length > 0 && (
        <>
          <h2>{h.theme ? `Ďalšie výlety ${REGION_IN[h.region!]}` : `Podľa toho, čo hľadáte`}</h2>
          <div className="flex flex-wrap gap-2">
            {sameRegion.map((x) => (
              <Link key={x.path} href={x.path} className={chip}>
                {x.theme ? x.theme.title : `Všetky výlety`}
              </Link>
            ))}
          </div>
        </>
      )}
      {sameTheme.length > 0 && (
        <>
          <h2>{h.theme!.title} v ďalších pohoriach</h2>
          <div className="flex flex-wrap gap-2">
            {nationwide && (
              <Link href={nationwide.path} className={chip}>
                Celé Slovensko
              </Link>
            )}
            {sameTheme.map((x) => (
              <Link key={x.path} href={x.path} className={chip}>
                {label(x)}
              </Link>
            ))}
          </div>
        </>
      )}
      <p>
        <Link href="/vylety">Všetky výlety podľa pohoria a témy</Link> · <Link href="/vylety-z">Výlety podľa mesta, odkiaľ idete</Link>
      </p>
    </InfoPage>
  );
}

/** /vylety: every hub, regions first, then themes. */
export async function HubIndex() {
  const hubs = await allHubs();
  const regions = hubs.filter((h) => h.region && !h.theme);
  const themes = hubs.filter((h) => !h.region);
  return (
    <InfoPage title="Výlety podľa pohoria a témy" intro="Jednodňové výlety na Slovensku podľa pohoria alebo podľa toho, čo hľadáte: s deťmi, k hradom, k vodopádom alebo bez auta.">
      <h2>Podľa pohoria</h2>
      <div className="flex flex-wrap gap-2">
        {regions.map((h) => (
          <Link key={h.path} href={h.path} className={chip}>
            {h.regionName} ({h.trips.length})
          </Link>
        ))}
      </div>
      <h2>Podľa témy</h2>
      <div className="flex flex-wrap gap-2">
        {THEMES.flatMap((th) => themes.filter((h) => h.theme === th)).map((h) => (
          <Link key={h.path} href={h.path} className={chip}>
            {h.theme!.title} ({h.trips.length})
          </Link>
        ))}
      </div>
    </InfoPage>
  );
}
