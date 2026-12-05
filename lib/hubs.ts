import type { DestinationKind, RegionId, TripSummary } from "@/lib/tripSchema";

/**
 * Hub pages /vylety/{region}, /vylety/{theme} and /vylety/{region}/{theme} (C250, Peter 5 Dec 2026):
 * lists of trips we already have, under the phrases people search ("výlety s deťmi Malá Fatra",
 * "vodopády na Slovensku"), so Google reaches the trip pages through them. Slovak only.
 */

/** "v Malej Fatre": the locative for titles. Regions missing here (the catch-all "dalsie") get no hub. */
export const REGION_IN: Partial<Record<RegionId, string>> = {
  tatry: "v Tatrách",
  "slovensky-raj": "v Slovenskom raji",
  "mala-fatra": "v Malej Fatre",
  "male-karpaty": "v Malých Karpatoch",
  "velka-fatra": "vo Veľkej Fatre",
  "nizke-tatry": "v Nízkych Tatrách",
  "chocske-vrchy-orava": "v Chočských vrchoch a na Orave",
  pieniny: "v Pieninách",
  "kysuce-javorniky": "na Kysuciach a v Javorníkoch",
  "strazovske-vrchy": "v Strážovských vrchoch a Súľovských skalách",
  "biele-karpaty": "v Bielych Karpatoch",
  "inovec-tribec-vtacnik": "v Považskom Inovci, Tribeči a Vtáčniku",
  "stiavnicke-kremnicke-vrchy": "v Štiavnických a Kremnických vrchoch",
  "polana-muran": "na Poľane a Muránskej planine",
  "slovensky-kras": "v Slovenskom krase a Volovských vrchoch",
  "levocske-cergov": "v Levočských vrchoch, Branisku a Čergove",
  vychod: "v Slanských vrchoch, Vihorlate a Poloninách",
  "krupina-cerova": "na Krupinskej planine, Ipli a Cerovej vrchovine",
  "kosice-juh": "v Košickej kotline a na juhu východu",
};

export interface Theme {
  id: string;
  /** Page title before the place: "Výlety s deťmi", "Hrady". */
  title: string;
  /** Lower-case, for sentences and chips: "výlety s deťmi". */
  lower: string;
  /** One sentence on what the list holds. */
  about: string;
  keep: (t: TripSummary) => boolean;
}

const kind = (k: DestinationKind) => (t: TripSummary) => t.destination.kind === k;

export const THEMES: Theme[] = [
  { id: "s-detmi", title: "Výlety s deťmi", lower: "výlety s deťmi", about: "Krátke a bezpečné trasy, ktoré zvládnu aj deti.", keep: (t) => t.family_friendly },
  { id: "lahke-tury", title: "Ľahké túry", lower: "ľahké túry", about: "Trasy bez veľkého stúpania, vhodné na prvý výlet alebo pomalšie tempo.", keep: (t) => t.difficulty === "lahka" },
  { id: "kratke-vylety", title: "Krátke výlety do 2 hodín", lower: "krátke výlety do 2 hodín", about: "Tam aj späť do dvoch hodín chôdze, bez prestávok.", keep: (t) => t.duration_min <= 120 },
  { id: "autobusom-a-vlakom", title: "Výlety autobusom a vlakom", lower: "výlety autobusom a vlakom", about: "Štart je pri zastávke autobusu alebo pri stanici, auto netreba.", keep: (t) => t.transit != null },
  { id: "hrady", title: "Hrady", lower: "hrady", about: "Výlety k hradom a zrúcaninám.", keep: kind("hrad") },
  { id: "vyhliadky", title: "Vyhliadky", lower: "vyhliadky", about: "Výlety na vyhliadky a rozhľadne.", keep: kind("vyhliadka") },
  { id: "vodopady", title: "Vodopády", lower: "vodopády", about: "Výlety k vodopádom.", keep: kind("vodopad") },
  { id: "rokliny", title: "Rokliny", lower: "rokliny", about: "Výlety do roklín a tiesňav.", keep: kind("roklina") },
  { id: "plesa", title: "Plesá", lower: "plesá", about: "Výlety k plesám a jazerám.", keep: kind("pleso") },
  { id: "jaskyne", title: "Jaskyne", lower: "jaskyne", about: "Výlety k jaskyniam.", keep: kind("jaskyna") },
  { id: "chaty", title: "Chaty", lower: "chaty", about: "Výlety k horským chatám.", keep: kind("chata") },
];

/** A region + theme hub needs at least this many trips; fewer is a thin page. Region hubs and nationwide
 * theme hubs are always built, so a trip page can link its own without reading the trip index (TripSheet). */
export const HUB_MIN = 8;
/** Rows shown before the rest folds into "Ďalšie"; all of them stay in the page as links. */
export const HUB_SHOWN = 40;
/** A nationwide list longer than this points to its region pages for the rest. */
export const HUB_MAX = 200;

export interface Hub {
  path: string;
  region: RegionId | null;
  regionName: string | null;
  theme: Theme | null;
  trips: TripSummary[];
}

export function themeById(id: string): Theme | undefined {
  return THEMES.find((t) => t.id === id);
}

/** Every hub, best-known trips first in each. Region ids and theme ids never overlap (a test checks). */
export function buildHubs(all: TripSummary[]): Hub[] {
  const sorted = [...all].sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name, "sk"));
  const regions = new Map<RegionId, string>();
  for (const t of sorted) if (REGION_IN[t.region] && !regions.has(t.region)) regions.set(t.region, t.region_name);
  const hubs: Hub[] = [];
  for (const theme of THEMES) {
    const trips = sorted.filter(theme.keep);
    if (trips.length > 0) hubs.push({ path: `/vylety/${theme.id}`, region: null, regionName: null, theme, trips });
  }
  for (const [region, regionName] of regions) {
    const inRegion = sorted.filter((t) => t.region === region);
    hubs.push({ path: `/vylety/${region}`, region, regionName, theme: null, trips: inRegion });
    for (const theme of THEMES) {
      const trips = inRegion.filter(theme.keep);
      // Not when the theme keeps nearly the whole region: the page would copy the region's own.
      if (trips.length >= HUB_MIN && trips.length < inRegion.length * 0.9) hubs.push({ path: `/vylety/${region}/${theme.id}`, region, regionName, theme, trips });
    }
  }
  return hubs;
}

/** "Výlety s deťmi v Malej Fatre", "Hrady na Slovensku", "Výlety a túry v Tatrách". */
export function hubTitle(h: Hub): string {
  const where = h.region ? REGION_IN[h.region]! : "na Slovensku";
  return h.theme ? `${h.theme.title} ${where}` : `Výlety a túry ${where}`;
}

/** "12 výletov" (1 výlet, 2-4 výlety, 5+ výletov). */
export function tripsWord(n: number): string {
  return n === 1 ? "1 výlet" : n >= 2 && n <= 4 ? `${n} výlety` : `${n.toLocaleString("sk-SK")} výletov`;
}

/** The hubs a trip page links to: its region, then what it is (castle, waterfall...) or "s deťmi" nationwide. */
export function hubsOfTrip(t: { region: RegionId; region_name: string; family_friendly: boolean; destination: { kind: DestinationKind } }): { path: string; label: string }[] {
  const out: { path: string; label: string }[] = [];
  if (REGION_IN[t.region]) out.push({ path: `/vylety/${t.region}`, label: `Výlety a túry ${REGION_IN[t.region]}` });
  const kindTheme = THEMES.find((th) => th.id !== "s-detmi" && th.keep({ destination: t.destination } as TripSummary) && ["hrady", "vyhliadky", "vodopady", "rokliny", "plesa", "jaskyne", "chaty"].includes(th.id));
  if (kindTheme) out.push({ path: `/vylety/${kindTheme.id}`, label: `${kindTheme.title} na Slovensku` });
  if (t.family_friendly) out.push({ path: "/vylety/s-detmi", label: "Výlety s deťmi na Slovensku" });
  return out;
}
