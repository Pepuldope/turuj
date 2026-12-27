import Link from "next/link";
import { notFound } from "next/navigation";
import { Here, PageBackLink } from "@/components/CameFrom";
import { HubMap } from "@/components/HubMap";
import { HubLiveMap, type HubPoint } from "@/components/HubLiveMap";
import { JsonLd } from "@/components/JsonLd";
import { SiteFooter } from "@/components/SiteFooter";
import { TownTile } from "@/components/TownTile";
import { ClosedSinks } from "@/components/ClosedSinks";
import { InfoPage } from "@/components/InfoPage";
import { getAllTrips, getCarWalks, getPhotos, photoSource, readPublicJson, type PlacePhoto } from "@/lib/tripFiles";
import { DIFFICULTY_LABEL, GOAL_LABEL, GOAL_PLURAL, formatDistance, formatDurationShort } from "@/lib/format";
import { GOAL_COLOUR } from "@/lib/palette";
import { HUB_MAX, REGION_IN, THEMES, buildHubs, hubTitle, tripsWord, type Hub } from "@/lib/hubs";
import { closedRange, closedSeason, type TownTile as Tile } from "@/lib/townTrips";
import { absoluteUrl } from "@/lib/site";
import { pageMetadata } from "@/lib/seo";
import { photoFocus } from "@/lib/photoFocus";
import type { DestinationKind, TripSummary } from "@/lib/tripSchema";

let cached: Promise<Hub[]> | null = null;
/** Built once per build: the pages are static (generateStaticParams), so the Worker never runs this. */
export function allHubs(): Promise<Hub[]> {
  cached ??= getAllTrips().then(buildHubs);
  return cached;
}

export async function findHub(path: string): Promise<Hub | undefined> {
  return (await allHubs()).find((h) => h.path === path);
}

type Ring = [number, number][];
interface Area { id: string; ring: Ring }
let shapes: Promise<{ border: Ring; areas: Area[] }> | null = null;
/** The country outline and the region shapes the home map already uses (public/data/map). */
function getShapes() {
  shapes ??= Promise.all([
    readPublicJson<{ geometry: { coordinates: Ring[] } }>("data/map/border.json"),
    readPublicJson<{ features: { properties: { id: string }; geometry: { type: string; coordinates: Ring[] } }[] }>("data/map/areas.json"),
  ]).then(([b, a]) => ({
    border: b?.geometry.coordinates[0] ?? [],
    areas: (a?.features ?? []).filter((f) => f.geometry.type === "Polygon").map((f) => ({ id: f.properties.id, ring: f.geometry.coordinates[0] })),
  }));
  return shapes;
}

const point = (t: TripSummary): HubPoint => ({ slug: t.slug, name: t.name, colour: GOAL_COLOUR[t.destination.kind] ?? GOAL_COLOUR.ine, lon: t.destination.location.lon, lat: t.destination.location.lat });

const names = (ts: TripSummary[], n: number) => ts.slice(0, n).map((t) => t.name).join(", ");

export async function hubMetadata(path: string) {
  const h = await findHub(path);
  if (!h) return { title: "Stránka sa nenašla", robots: { index: false } };
  const title = hubTitle(h);
  const photos = await getPhotos();
  const top = h.trips.find((t) => photos[t.destination.osm ?? `trip/${t.slug}`]);
  const p = top ? photos[top.destination.osm ?? `trip/${top.slug}`] : null;
  return pageMetadata({
    title: `${title}: ${tripsWord(h.trips.length)} na jeden deň`,
    description: `${title}: ${names(h.trips, 3)} a ďalšie. Čas, dĺžka, stúpanie, parkovanie a spoje pre každý výlet.`.slice(0, 158),
    path: h.path,
    english: false,
    ...(p ? { image: { url: p.url, width: p.w, height: p.h, alt: top!.name } } : {}),
  });
}

/** One row of photo tiles: a sideways rail on phones, five across from 1024 px (as on town pages). */
const RAIL =
  "-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1.5 [scrollbar-width:none] " +
  "md:max-lg:-mx-6 md:max-lg:scroll-px-6 md:max-lg:px-6 lg:mx-0 lg:grid lg:snap-none lg:grid-cols-5 lg:gap-x-4 lg:gap-y-5 lg:overflow-visible lg:px-0 lg:pb-0";
const PER_ROW = 10;
/** The best-known row on a region page: the place most people come for, before the rows by kind. */
const chip = "rounded-full border border-[var(--border)] bg-[var(--card-bg)] px-3 py-1.5 text-sm font-semibold !no-underline !text-[var(--foreground)] hover:border-[var(--accent)]";

interface Row { title: string; href?: string; count: number; trips: TripSummary[] }

const KIND_ROWS: { title: string; kinds: DestinationKind[] }[] = [
  { title: "Túry na vrcholy", kinds: ["vrchol"] },
  { title: "Hrady a zrúcaniny", kinds: ["hrad"] },
  { title: "Vyhliadky a rozhľadne", kinds: ["vyhliadka"] },
  { title: "Jaskyne, plesá, vodopády a rokliny", kinds: ["jaskyna", "pleso", "vodopad", "roklina"] },
  { title: "Ku chatám", kinds: ["chata"] },
];

/** The rows of a hub: a region by kind and for kids; a theme by region. Each row only once it has 3 trips. */
function rowsOf(h: Hub, hubs: Hub[]): Row[] {
  const rows: Row[] = [];
  const link = (region: string | null, theme: string) => hubs.find((x) => x.region === region && x.theme?.id === theme)?.path;
  if (!h.theme) {
    rows.push({ title: "Najznámejšie", count: h.trips.length, trips: h.trips });
    for (const r of KIND_ROWS) {
      const ts = h.trips.filter((t) => r.kinds.includes(t.destination.kind));
      if (ts.length >= 3) rows.push({ title: r.title, count: ts.length, trips: ts, href: r.kinds.length === 1 ? link(h.region, { vrchol: "", hrad: "hrady", vyhliadka: "vyhliadky", chata: "chaty" }[r.kinds[0] as string] ?? "") : undefined });
    }
    const kids = h.trips.filter((t) => t.family_friendly);
    if (kids.length >= 3) rows.push({ title: "S deťmi", count: kids.length, trips: kids, href: link(h.region, "s-detmi") });
    const bus = h.trips.filter((t) => t.transit);
    if (bus.length >= 3 && bus.length < h.trips.length) rows.push({ title: "Bez auta, autobusom a vlakom", count: bus.length, trips: bus, href: link(h.region, "autobusom-a-vlakom") });
  } else if (!h.region) {
    rows.push({ title: "Najznámejšie na Slovensku", count: h.trips.length, trips: h.trips });
    const byRegion = new Map<string, TripSummary[]>();
    for (const t of h.trips) if (REGION_IN[t.region]) byRegion.set(t.region, [...(byRegion.get(t.region) ?? []), t]);
    // The six regions with the most; the others are a chip away in "Podľa pohoria" below.
    for (const [region, ts] of [...byRegion].sort((a, b) => b[1].length - a[1].length).slice(0, 6)) {
      if (ts.length >= 3) rows.push({ title: `${h.theme.title} ${REGION_IN[region as keyof typeof REGION_IN]}`, count: ts.length, trips: ts, href: link(region, h.theme.id) });
    }
  } else {
    rows.push({ title: "Najznámejšie", count: h.trips.length, trips: h.trips });
    for (const r of KIND_ROWS) {
      const ts = h.trips.filter((t) => r.kinds.includes(t.destination.kind));
      if (ts.length >= 3 && ts.length < h.trips.length) rows.push({ title: r.title, count: ts.length, trips: ts });
    }
  }
  return rows;
}

function tileOf(t: TripSummary, photos: Record<string, PlacePhoto>, walks: Map<string, number>): Tile {
  return {
    slug: t.slug,
    name: t.name,
    kind: t.destination.kind,
    carMin: 0,
    walkMin: walks.get(t.slug) ?? t.duration_min,
    kids: t.family_friendly,
    photo: photos[t.destination.osm ?? `trip/${t.slug}`] ?? null,
    closedSeason: closedSeason(t),
    closedRange: closedRange(t),
  };
}

/** The figures under the title: what a person deciding where to go wants to know first. */
function figures(h: Hub): { n: string; label: string }[] {
  const ts = h.trips;
  const top = [...ts].sort((a, b) => (b.max_ele_m ?? 0) - (a.max_ele_m ?? 0))[0];
  const out = [
    { n: ts.length.toLocaleString("sk-SK"), label: ts.length === 1 ? "výlet" : ts.length < 5 ? "výlety" : "výletov" },
    { n: String(ts.filter((t) => t.family_friendly).length), label: "s deťmi" },
    { n: String(ts.filter((t) => t.duration_min <= 120).length), label: "do 2 hodín" },
    { n: String(ts.filter((t) => t.transit).length), label: "autobusom či vlakom" },
  ];
  if (top?.max_ele_m) out.push({ n: `${top.max_ele_m.toLocaleString("sk-SK")} m`, label: `najvyššie: ${top.name}` });
  return out;
}

/** A few sentences from the hub's own facts, different for each page. */
function intro(h: Hub): string {
  const ts = h.trips;
  const kinds = new Map<DestinationKind, number>();
  for (const t of ts) kinds.set(t.destination.kind, (kinds.get(t.destination.kind) ?? 0) + 1);
  const mix = [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${GOAL_PLURAL[k].toLowerCase()} ${n}`);
  const easy = ts.filter((t) => t.difficulty === "lahka").length;
  const where = (h.region && REGION_IN[h.region]) || "na Slovensku";
  const lines = [
    h.theme ? `${h.theme.about} ${where[0].toUpperCase()}${where.slice(1)} ich je ${tripsWord(ts.length)}.` : `${where[0].toUpperCase()}${where.slice(1)} je ${tripsWord(ts.length)} na jeden deň: ${mix.join(", ")}.`,
    `Najznámejšie sú ${names(ts, 3)}.`,
    `${easy} z nich ${easy === 1 ? "je ľahký" : easy < 5 ? "sú ľahké" : "je ľahkých"}. Pri každom výlete nájdete čas, stúpanie, parkovanie, autobus či vlak a kedy najneskôr vyraziť.`,
  ];
  return lines.join(" ");
}

/** A hub page: big photo, figures, a drawn map, rows of photo tiles, then the whole list as plain links. */
export async function HubView({ path }: { path: string }) {
  const hubs = await allHubs();
  const h = hubs.find((x) => x.path === path);
  if (!h) notFound();
  const [photos, walks, { border, areas }] = await Promise.all([getPhotos(), getCarWalks(), getShapes()]);
  const title = hubTitle(h);
  const photoOf = (t: TripSummary) => photos[t.destination.osm ?? `trip/${t.slug}`] ?? null;
  const hero = h.trips.slice(0, 30).find((t) => {
    const p = photoOf(t);
    return p && p.w >= p.h;
  }) ?? h.trips.find((t) => photoOf(t));
  const heroPhoto = hero ? photoOf(hero)! : null;
  const list = h.trips.slice(0, HUB_MAX);
  // Each trip in one row only (the first that has it), so the rows don't repeat the best-known ones.
  const shown = new Set<string>();
  const rows = rowsOf(h, hubs)
    .map((r) => {
      const fresh = r.trips.filter((t) => !shown.has(t.slug)).slice(0, PER_ROW);
      for (const t of fresh) shown.add(t.slug);
      return { ...r, tiles: fresh.map((t) => tileOf(t, photos, walks)).sort((a, b) => Number(!a.photo) - Number(!b.photo)) };
    })
    .filter((r) => r.tiles.length >= 3);
  const named = h.trips.slice(0, h.region ? 6 : 8);
  const area = h.region ? (areas.find((a) => a.id === h.region)?.ring ?? null) : null;
  const pts = h.trips.map((t) => t.destination.location);
  const focus: [number, number, number, number] = h.region
    ? [Math.min(...pts.map((p) => p.lon)), Math.min(...pts.map((p) => p.lat)), Math.max(...pts.map((p) => p.lon)), Math.max(...pts.map((p) => p.lat))]
    : [16.83, 47.73, 22.57, 49.62];
  const sameRegion = h.region ? hubs.filter((x) => x.region === h.region && x !== h && x.theme) : [];
  const regionHub = h.region && h.theme ? hubs.find((x) => x.region === h.region && !x.theme) : undefined;
  const nationwide = h.theme && h.region ? hubs.find((x) => x.theme === h.theme && !x.region) : undefined;
  const otherRegions = !h.theme ? hubs.filter((x) => x.region && !x.theme && x !== h) : [];
  const themeByRegion = h.theme && !h.region ? hubs.filter((x) => x.theme === h.theme && x.region) : [];
  const credits = [...new Map([hero, ...rows.flatMap((r) => r.trips.slice(0, PER_ROW))].filter((t): t is TripSummary => !!t && !!photoOf(t)).map((t) => [t.slug, t])).values()];
  const crumbs = [
    { name: "Výlety", path: "/vylety" },
    ...(regionHub ? [{ name: regionHub.regionName ?? "", path: regionHub.path }] : []),
    { name: title, path: h.path },
  ];
  const kindsShown = [...new Set(h.trips.map((t) => t.destination.kind))];

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-6 md:max-lg:max-w-none md:max-lg:px-6 lg:max-w-4xl lg:gap-8 lg:px-6">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "BreadcrumbList", itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: absoluteUrl(c.path) })) },
            { "@type": "ItemList", name: title, numberOfItems: list.length, itemListElement: list.slice(0, 50).map((t, i) => ({ "@type": "ListItem", position: i + 1, url: absoluteUrl(`/trasa/${t.slug}`), name: t.name })) },
          ],
        }}
      />
      <div className="flex items-center justify-between gap-3">
        <PageBackLink />
        <Here label={h.regionName ?? h.theme?.title ?? "Výlety"} />
      </div>

      {/* The first screen: the area's best-known place as a big photo, the title on it. */}
      <header className="relative -mx-4 overflow-hidden text-white sm:mx-0 sm:rounded-3xl" style={{ background: GOAL_COLOUR[hero?.destination.kind ?? "vrchol"] }}>
        {heroPhoto && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={heroPhoto.url} alt={hero!.name} width={heroPhoto.w} height={heroPhoto.h} crossOrigin="anonymous" referrerPolicy="no-referrer" fetchPriority="high" style={{ objectPosition: photoFocus(heroPhoto.url) }} className="absolute inset-0 h-full w-full object-cover text-transparent" />
        )}
        <div className="relative flex min-h-[260px] flex-col justify-end gap-1.5 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-4 pt-24 pb-5 sm:px-6 lg:min-h-[340px]">
          <h1 className="max-w-[18ch] text-[2.2rem] leading-[1.02] font-extrabold tracking-tight [text-shadow:0_1px_12px_rgba(0,0,0,.4)] lg:text-[2.9rem]">{title}</h1>
          {hero && <p className="text-[13px] font-semibold opacity-90">Na fotke: {hero.name}</p>}
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
        {figures(h).map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="sr-only">{f.label}</dt>
            <dd className="font-data text-[1.9rem] leading-none font-extrabold text-[var(--accent)]">{f.n}</dd>
            <dd className="mt-1 truncate text-[13px] text-[var(--muted)]">{f.label}</dd>
          </div>
        ))}
      </dl>

      <section className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <div className="flex flex-col gap-2">
          {/* The real map loads over the drawn one when it comes into view; the drawn one stays for no-JS and crawlers. */}
          <div className="relative h-[340px] overflow-hidden rounded-2xl bg-[var(--card-bg)] sm:h-[420px] [&>svg]:h-full [&>svg]:w-full [&>svg]:object-contain">
            <HubMap border={border} area={area} trips={h.trips} named={named} focus={focus} />
            <HubLiveMap points={h.trips.map(point)} top={named.map(point)} area={area} bounds={focus} />
          </div>
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-[var(--muted)]">
            {kindsShown.map((k) => (
              <span key={k} className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: GOAL_COLOUR[k] }} />
                {GOAL_LABEL[k]}
              </span>
            ))}
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <p className="text-[15px] leading-relaxed">{intro(h)}</p>
          <ol className="flex flex-col gap-1.5">
            {named.map((t, i) => (
              <li key={t.slug} className="flex items-baseline gap-2.5">
                <span className="grid h-6 w-6 flex-none place-items-center rounded-full text-[12px] font-extrabold text-white" style={{ background: GOAL_COLOUR[t.destination.kind] }}>
                  {i + 1}
                </span>
                <Link href={`/trasa/${t.slug}`} className="min-w-0 font-semibold hover:underline">
                  {t.name}
                </Link>
                <span className="ml-auto flex-none text-[12.5px] whitespace-nowrap text-[var(--muted)]">{formatDurationShort(walks.get(t.slug) ?? t.duration_min)}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {rows.map((row) => (
        <section key={row.title} className="flex flex-col gap-2.5">
          <h2 className="flex items-baseline justify-between gap-2 text-[1.35rem] leading-tight font-extrabold tracking-tight">
            {row.href ? (
              <Link href={row.href} className="hover:underline">
                {row.title} ›
              </Link>
            ) : (
              row.title
            )}
            <span className="text-sm font-medium text-[var(--muted)]">{row.count}</span>
          </h2>
          <div className={RAIL}>
            {row.tiles.map((tile) => {
              const t = h.trips.find((x) => x.slug === tile.slug)!;
              return (
                <ClosedSinks key={tile.slug} range={tile.closedRange}>
                  <TownTile tile={tile} facts={[`${formatDurationShort(tile.walkMin)} pešo · ${DIFFICULTY_LABEL[t.difficulty].toLowerCase()}`, h.region ? (t.transit ? "aj autobusom/vlakom" : `↑ ${t.ascent_m} m`) : t.region_name]} />
                </ClosedSinks>
              );
            })}
          </div>
        </section>
      ))}

      {(sameRegion.length > 0 || regionHub || nationwide) && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-[1.35rem] leading-tight font-extrabold tracking-tight">{h.region ? `Ďalej ${REGION_IN[h.region]}` : "Podľa pohoria"}</h2>
          <div className="flex flex-wrap gap-2">
            {regionHub && <Link href={regionHub.path} className={chip}>Všetky výlety</Link>}
            {sameRegion.map((x) => (
              <Link key={x.path} href={x.path} className={chip}>
                {x.theme!.title}
              </Link>
            ))}
            {nationwide && <Link href={nationwide.path} className={chip}>{nationwide.theme!.title} na celom Slovensku</Link>}
          </div>
        </section>
      )}
      {themeByRegion.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-[1.35rem] leading-tight font-extrabold tracking-tight">{h.theme!.title} podľa pohoria</h2>
          <div className="flex flex-wrap gap-2">
            {themeByRegion.map((x) => (
              <Link key={x.path} href={x.path} className={chip}>
                {x.regionName} ({x.trips.length})
              </Link>
            ))}
          </div>
        </section>
      )}
      {otherRegions.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-[1.35rem] leading-tight font-extrabold tracking-tight">Ďalšie pohoria</h2>
          <div className="flex flex-wrap gap-2">
            {otherRegions.map((x) => (
              <Link key={x.path} href={x.path} className={chip}>
                {x.regionName}
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="flex items-baseline justify-between gap-2 text-[1.35rem] leading-tight font-extrabold tracking-tight">
          Všetky výlety v zozname
          <span className="text-sm font-medium text-[var(--muted)]">{list.length}</span>
        </h2>
        <details className="details-roll">
          <summary className="cursor-pointer text-sm font-semibold text-[var(--accent)]">Zobraziť zoznam</summary>
          <ul className="mt-2 grid gap-x-6 gap-y-1 text-[14px] sm:grid-cols-2 lg:grid-cols-3">
            {list.map((t) => (
              <li key={t.slug} className="flex items-baseline justify-between gap-2">
                <Link href={`/trasa/${t.slug}`} className="truncate underline-offset-2 hover:underline">
                  {t.name}
                </Link>
                <span className="flex-none text-xs text-[var(--muted)]">{formatDistance(t.distance_m)}</span>
              </li>
            ))}
          </ul>
          {h.trips.length > list.length && <p className="mt-2 text-sm text-[var(--muted)]">Zoznam ukazuje {HUB_MAX} najznámejších. Ďalšie nájdete na stránkach pohorí.</p>}
        </details>
      </section>

      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link href="/vylety" className="font-semibold text-[var(--accent)]">Všetky pohoria a témy</Link>
        <Link href="/vylety-z" className="font-semibold text-[var(--accent)]">Výlety podľa mesta</Link>
        <Link href="/" className="font-semibold text-[var(--accent)]">Mapa všetkých výletov</Link>
      </p>

      {credits.length > 0 && (
        <details className="details-roll text-[13px] text-[var(--muted)]">
          <summary className="cursor-pointer font-semibold">Autori fotiek</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {credits.map((t) => {
              const p = photoOf(t)!;
              return (
                <li key={t.slug}>
                  {t.name}: {p.author ? <a href={p.page} className="underline" rel="noopener">{p.author}</a> : <a href={p.page} className="underline" rel="noopener">zdroj</a>}, {p.license}, {photoSource(p)}
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <SiteFooter wide />
    </main>
  );
}

/** /vylety: every region as a photo card on a drawn map of Slovakia, then the themes. */
export async function HubIndex() {
  const hubs = await allHubs();
  const [photos, { border }] = await Promise.all([getPhotos(), getShapes()]);
  const regions = hubs.filter((h) => h.region && !h.theme).sort((a, b) => b.trips.length - a.trips.length);
  const themes = THEMES.flatMap((th) => hubs.filter((h) => !h.region && h.theme === th));
  const all = regions.flatMap((r) => r.trips);
  const photoOf = (t: TripSummary) => photos[t.destination.osm ?? `trip/${t.slug}`] ?? null;
  return (
    <InfoPage title="Výlety podľa pohoria a témy" intro="Jednodňové výlety na Slovensku podľa pohoria alebo podľa toho, čo hľadáte: s deťmi, k hradom, k vodopádom alebo bez auta.">
      <div className="relative h-[300px] overflow-hidden rounded-2xl bg-[var(--card-bg)] sm:h-[400px] [&>svg]:h-full [&>svg]:w-full">
        <HubMap border={border} area={null} trips={all} named={[]} focus={[16.83, 47.73, 22.57, 49.62]} />
        <HubLiveMap points={all.map(point)} top={[]} area={null} bounds={[16.83, 47.73, 22.57, 49.62]} />
      </div>
      <h2>Podľa pohoria</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {regions.map((h) => {
          const t = h.trips.find((x) => photoOf(x));
          const p = t ? photoOf(t) : null;
          return (
            <Link key={h.path} href={h.path} className="group relative block aspect-[4/3] overflow-hidden rounded-2xl !no-underline" style={{ background: GOAL_COLOUR.vrchol }}>
              {p && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.url} alt="" loading="lazy" crossOrigin="anonymous" referrerPolicy="no-referrer" style={{ objectPosition: photoFocus(p.url) }} className="absolute inset-0 h-full w-full object-cover transition-transform group-hover:scale-105" />
              )}
              <span className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black/70 to-transparent p-3 !text-white">
                <span className="text-[15px] leading-tight font-extrabold">{h.regionName}</span>
                <span className="text-[12.5px] opacity-90">{tripsWord(h.trips.length)}</span>
              </span>
            </Link>
          );
        })}
      </div>
      <h2>Podľa témy</h2>
      <div className="flex flex-wrap gap-2">
        {themes.map((h) => (
          <Link key={h.path} href={h.path} className={chip}>
            {h.theme!.title} ({h.trips.length})
          </Link>
        ))}
      </div>
      <p className="text-[12.5px] text-[var(--muted)]">Fotky: Wikimedia Commons, autori sú uvedení na stránke každého pohoria a výletu.</p>
    </InfoPage>
  );
}
