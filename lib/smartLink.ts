/**
 * The "smart link" an AI assistant (or anyone) can write without knowing our page addresses (Peter, 1 Jan 2027:
 * "User asks AI to make them a trip to X from Y? It sends them to turuj.sk, with the info pre-filled"):
 *
 *   https://turuj.sk/vylet?do=Veľký Rozsutec&z=Žilina&den=2027-01-10&deti=1
 *   https://turuj.sk/en/vylet?to=Rozsutec&from=Zilina&date=saturday&kids=1
 *
 * Every part is optional and forgiving (no accents, a small typo, "zo Žiliny", "sobota"). /vylet answers with a
 * redirect to the trip page (or the town's trip list when only the start is known), carrying the start town (?z=),
 * the day and the kids pace. Pure, so it is unit tested; app/vylet/route.ts does the reading.
 */
import { fuzzyScore } from "@/lib/fuzzy";
import { plain } from "@/lib/placeSearch";
import { addDaysIso, daysBetween } from "@/lib/days";

export interface LinkTrip {
  slug: string;
  name: string;
  rank: number;
  /** Other names the place goes by (the searched name, the map name). */
  alt?: string[];
}

export interface LinkTown {
  id: string;
  name: string;
}

export interface SmartLinkAsk {
  to: string | null;
  from: string | null;
  day: string | null;
  kids: boolean;
}

/** How far ahead a link may set the day: the trip page plans the weather and light this far. */
export const LINK_DAYS_AHEAD = 30;

/** Each key in Slovak, English, and the words an assistant is likely to guess. */
const KEYS = {
  to: ["do", "to", "ciel", "cieľ", "kam", "miesto", "place", "trip", "vylet", "výlet"],
  from: ["z", "zo", "from", "start", "odkial", "odkiaľ", "mesto", "town"],
  day: ["den", "deň", "date", "day", "kedy", "when"],
  kids: ["deti", "kids", "children", "s-detmi"],
} as const;

function first(q: URLSearchParams, keys: readonly string[]): string | null {
  for (const k of keys) {
    const v = q.get(k);
    if (v !== null && v.trim() !== "") return v.trim().slice(0, 80);
  }
  return null;
}

const YES = new Set(["1", "ano", "áno", "yes", "true", "y"]);

export function readSmartLink(search: string): SmartLinkAsk {
  const q = new URLSearchParams(search);
  const kids = first(q, KEYS.kids);
  return { to: first(q, KEYS.to), from: first(q, KEYS.from), day: first(q, KEYS.day), kids: kids !== null && YES.has(plain(kids)) };
}

/** Words that say what kind of walk it is, not which place: dropped before matching ("túra na Kriváň"). */
const FILLER = new Set(["tura", "turu", "vylet", "na", "do", "k", "ku", "trip", "hike", "to", "the", "a"]);
/** Words many places share ("štít", "Veľký"): never enough on their own once a word was left out. */
const GENERIC = new Set(["hrad", "zrucanina", "stit", "vrch", "vrchol", "hora", "pleso", "jaskyna", "vodopad", "dolina", "chata", "sedlo", "kopec", "rozhladna", "vyhliadka", "oko", "velky", "maly", "velka", "mala", "velke", "male", "nizne", "vysne", "prielom", "tiesnava", "roklina"]);
const words = (s: string) => plain(s).split(/[\s\-–,.()/]+/).filter((w) => w && !FILLER.has(w));

interface Prepared {
  t: LinkTrip;
  /** The words of each of its names, accents and filler words dropped. */
  names: string[][];
}

const prepared = new WeakMap<readonly LinkTrip[], Prepared[]>();
function prepare(trips: readonly LinkTrip[]): Prepared[] {
  let p = prepared.get(trips);
  if (!p) {
    p = trips.map((t) => ({ t, names: [t.name, ...(t.alt ?? [])].map(words) }));
    prepared.set(trips, p);
  }
  return p;
}

/** A query word fits a word of the name: the start of it ("rozsut"), or the name word plus an ending ("devinsky" ~ "devin"). */
const fits = (w: string, h: string) => h.startsWith(w) || (h.length >= 4 && w.startsWith(h) && w.length - h.length <= 4);

/** 0 = the whole name, 1+ = every query word fits a word of the name (fewer extra name words is better); null = no. */
function plainScore(want: string[], names: string[][]): number | null {
  let best: number | null = null;
  for (const have of names) {
    const s = have.join(" ") === want.join(" ") ? 0 : want.every((w) => have.some((h) => fits(w, h))) ? 1 + Math.max(0, have.length - want.length) * 0.1 : null;
    if (s !== null && (best === null || s < best)) best = s;
  }
  return best;
}

function bestOf(list: Prepared[], score: (p: Prepared) => number | null): LinkTrip | null {
  let best: { t: LinkTrip; s: number } | null = null;
  for (const p of list) {
    const s = score(p);
    if (s === null) continue;
    if (!best || s < best.s || (s === best.s && p.t.rank > best.t.rank)) best = { t: p.t, s };
  }
  return best?.t ?? null;
}

/**
 * The trip a name means: the whole name, then every word fitting a word of the name, then the same with a
 * typo or two, and last with one word left out ("Vihorlat Morské oko", "Devínsky hrad"). Between equally
 * good matches the better known place wins (rank). The cheap rounds go first: the typo round alone is a few ms.
 */
export function matchTrip(trips: readonly LinkTrip[], name: string): LinkTrip | null {
  const want = words(name);
  if (want.length === 0) return null;
  const list = prepare(trips);
  const found = bestOf(list, (p) => plainScore(want, p.names));
  if (found) return found;
  if (want.length > 1) {
    for (let i = 0; i < want.length; i++) {
      const fewer = want.filter((_, j) => j !== i);
      // What is left must still name a place: "štít" alone would match any peak.
      if (fewer.every((w) => GENERIC.has(w) || w.length < 4)) continue;
      // Left out only a kind word ("hrad"), or a word no place has ("Vihorlat"); and a name of another kind
      // doesn't count: "Lomnický štít" is not "Lomnický vrch".
      const dropped = want[i];
      if (!GENERIC.has(dropped) && list.some((p) => p.names.some((n) => n.some((h) => fits(dropped, h))))) continue;
      const sameKind = (n: string[]) => n.every((h) => !GENERIC.has(h) || want.includes(h));
      const hit = bestOf(list, (p) => plainScore(fewer, p.names.filter(sameKind)));
      if (hit) return hit;
    }
  }
  return bestOf(list, (p) => {
    let best: number | null = null;
    for (const have of p.names) {
      const d = fuzzyScore(want, have.join(" "));
      if (d !== null && (best === null || d < best)) best = d;
    }
    return best;
  });
}

/** "zo Žiliny", "Zilina", "žilina" and "zilina" (the id) all find Žilina; the genitive by its stem. */
export function matchTown(towns: readonly LinkTown[], name: string): LinkTown | null {
  const raw = plain(name).replace(/^(z|zo|from)\s+/, "").trim();
  if (!raw) return null;
  const id = raw.replace(/\s+/g, "-");
  const exact = towns.find((t) => t.id === id || plain(t.name) === raw);
  if (exact) return exact;
  // A case ending: "ziliny", "bratislavy", "popradu", "kosic" share the stem of the name, minus its last letters.
  const hits = towns.filter((t) => {
    const n = plain(t.name);
    return n.length >= 5 && n.split(" ").length === raw.split(" ").length && Math.abs(raw.length - n.length) <= 2 && raw.startsWith(n.slice(0, -2));
  });
  if (hits.length === 1) return hits[0];
  const fuzzy = towns
    .map((t) => ({ t, d: fuzzyScore(raw.split(" "), plain(t.name)) }))
    .filter((x) => x.d !== null)
    .sort((a, b) => (a.d as number) - (b.d as number));
  return fuzzy.length && (fuzzy.length === 1 || fuzzy[0].d !== fuzzy[1].d) ? fuzzy[0].t : null;
}

const WEEKDAYS: Record<string, number> = {
  nedela: 0, sunday: 0, pondelok: 1, monday: 1, utorok: 2, tuesday: 2, streda: 3, wednesday: 3,
  stvrtok: 4, thursday: 4, piatok: 5, friday: 5, sobota: 6, saturday: 6,
};

/** The day a link asks for, as YYYY-MM-DD from today (Slovak date); null when it is gone, too far or unreadable. */
export function readDay(day: string, today: string): string | null {
  const d = plain(day).replace(/^(v|vo|na|this|next)\s+/, "");
  let iso: string | null = null;
  if (d === "dnes" || d === "today") iso = today;
  else if (d === "zajtra" || d === "tomorrow") iso = addDaysIso(today, 1);
  else if (d === "vikend" || d === "weekend" || d === "sobotu") iso = nextWeekday(today, 6);
  else if (d === "nedelu") iso = nextWeekday(today, 0);
  else if (Object.hasOwn(WEEKDAYS, d)) iso = nextWeekday(today, WEEKDAYS[d]);
  else {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(d) ?? null;
    const sk = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})?$/.exec(d);
    const parts = m ? [m[1], m[2], m[3]] : sk ? [sk[3] ?? today.slice(0, 4), sk[2], sk[1]] : null;
    if (parts) {
      const [y, mo, da] = parts;
      const cand = `${y}-${mo.padStart(2, "0")}-${da.padStart(2, "0")}`;
      // A Slovak date without a year that is already behind us means next year's.
      iso = addDaysIso(cand, 0) !== cand ? null : !m && !sk?.[3] && cand < today ? `${Number(y) + 1}${cand.slice(4)}` : cand;
    }
  }
  if (!iso) return null;
  const ahead = daysBetween(today, iso);
  return ahead >= 0 && ahead <= LINK_DAYS_AHEAD ? iso : null;
}

function nextWeekday(today: string, weekday: number): string {
  const [y, m, d] = today.split("-").map(Number);
  const now = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDaysIso(today, (weekday - now + 7) % 7);
}

/**
 * Where the link goes: the trip page with the start, day and kids; the town's trip list when only the start
 * is known (or the place isn't found); else home. `?z=` is a town id the pages already read; `den`/`deti` are
 * read by the trip page (readLinkDay).
 */
export function smartLinkTarget(ask: SmartLinkAsk, trips: readonly LinkTrip[], towns: readonly LinkTown[], today: string, lang: "sk" | "en" = "sk"): string {
  const base = lang === "en" ? "/en" : "";
  const trip = ask.to ? matchTrip(trips, ask.to) : null;
  const town = ask.from ? matchTown(towns, ask.from) : null;
  const day = ask.day ? readDay(ask.day, today) : null;
  if (!trip) return town ? `${base}/vylety-z/${town.id}` : base || "/";
  const q = new URLSearchParams();
  if (town) q.set("z", town.id);
  if (day) q.set("den", day);
  if (ask.kids) q.set("deti", "1");
  const query = q.toString();
  return `${base}/trasa/${trip.slug}${query ? `?${query}` : ""}`;
}
