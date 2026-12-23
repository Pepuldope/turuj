import { formatDistance, formatDuration, formatWalk, POI_LABEL } from "@/lib/format";
import type { Town, TripDetail } from "@/lib/tripSchema";
import type { TrailDetail } from "@/lib/types";
import { townFrom } from "@/lib/townNames";
import { regionGenitive } from "@/lib/regionNames";
import { closurePeriod, closureManager } from "@/lib/closures";
import type { WalkFacts } from "@/lib/walkFacts";
import { stopsByWalk } from "@/lib/walkFacts";
import { isShortVisit } from "@/lib/tripAnswers";
import { haversineM } from "@/lib/geo";
import { LOOP_SUFFIX } from "@/lib/loopRoute";

// "O výlete": a few Slovak sentences about one trip, written from its own facts (length, climb,
// heights, what the walk passes, parking, bus or train, the drive from the nearest town). Every
// trip gets its own text this way, for people and for search engines, without copying anyone's
// (Peter 2026-10-30: more descriptions for SEO; other sites' texts are theirs).

const DIFFICULTY: Record<TripDetail["difficulty"], string> = {
  lahka: "ľahká",
  stredna: "stredne náročná",
  tazka: "náročná",
};

/** The same words for "výlet" (masculine), which a short visit is called (C61). */
const DIFFICULTY_TRIP: Record<TripDetail["difficulty"], string> = {
  lahka: "ľahký",
  stredna: "stredne náročný",
  tazka: "náročný",
};

const BY: Record<NonNullable<TripDetail["transit"]>["mode"], [string, string]> = {
  autobus: ["Autobusom", "zastávka"],
  elektricka: ["Električkou", "zastávka"],
  vlak: ["Vlakom", "stanica"],
};

/** How far from the goal a place counts as "next to it" in the first paragraph. */
const NEAR_GOAL_M = 1200;

/** "vyhliadka Posed", but "Marcelov hrad", not "hrad Marcelov hrad". */
function labelled(kind: keyof typeof POI_LABEL, name: string): string {
  const word = POI_LABEL[kind].toLowerCase();
  return name.toLowerCase().includes(word.slice(0, 4)) ? name : `${word} ${name}`;
}

/** "a, b a c" */
function list(items: string[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(", ")} a ${items[items.length - 1]}` : (items[0] ?? "");
}

export interface AboutInput {
  trip: TripDetail;
  detail: TrailDetail;
  /** The trip's nearest town page, and the car minutes from it (null = not known). */
  town: Town | null;
  driveMin: number | null;
  /** The walk as the page's facts and the meta description give it (from the default parking); null = the bare trail's numbers. */
  walk: WalkFacts | null;
  /** The place's routes (main first), for one line on how many we offer; absent = not said. */
  routes?: { slug: string; duration_min: number }[];
}

/** The "O výlete" paragraphs, each a few sentences; empty facts are left out. */
export function aboutTrip({ trip, detail, town, driveMin, walk: facts, routes }: AboutInput): string[] {
  const out: string[] = [];
  const loop = trip.route === "okruh";
  const lead = leadSentences(trip);
  // The first paragraph is about the PLACE, before our routes (Peter, 18 Dec 2026 12:02 and 12:26: "more text before the
  // trip on the map"): what it is, the best-known places next to it, how far it is from town, how many routes we have.
  const intro: string[] = lead ? [lead] : [];
  const goalName = trip.destination.name.toLowerCase();
  const sameAsGoal = (k: string) => k === goalName || (k.length > 3 && (goalName.includes(k) || k.includes(goalName)));
  const nearGoal = [...detail.pois]
    .filter((p) => p.name && !["obcerstvenie", "ihrisko", "pramen", "utulna"].includes(p.kind) && !sameAsGoal(p.name.toLowerCase()))
    .filter((p) => haversineM(p.location, trip.destination.location) <= NEAR_GOAL_M)
    .sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0));
  const nearNames = [...new Map(nearGoal.map((p) => [p.name.toLowerCase(), labelled(p.kind, p.name)])).values()].slice(0, 3);
  if (nearNames.length) intro.push(`Neďaleko sú aj ${list(nearNames)}.`);
  if (town && driveMin !== null && driveMin > 0) {
    intro.push(`${townFrom("sk", town.id, town.name).replace(/^z/, "Z")} je to autom asi ${formatDuration(driveMin)}.`);
  }
  const offered = (routes ?? []).filter((r) => !r.slug.endsWith(LOOP_SUFFIX));
  if (offered.length >= 2) {
    const mins = offered.map((r) => r.duration_min);
    const lo = Math.min(...mins);
    const hi = Math.max(...mins);
    intro.push(`Pripravili sme sem ${offered.length} ${offered.length <= 4 ? "trasy" : "trás"}${hi - lo >= 15 ? `, od ${formatDuration(lo)} do ${formatDuration(hi)} chôdze` : ""}.`);
  }
  if (intro.length) out.push(intro.join(" "));
  // A castle or show cave a short walk from the car park is a "výlet", not a "túra" (C61).
  const short = isShortVisit(trip.destination.kind, facts?.min ?? trip.duration_min);

  // The walk itself.
  const walk = [
    `Je to ${short ? `${DIFFICULTY_TRIP[trip.difficulty]} výlet` : `${DIFFICULTY[trip.difficulty]} túra`}${loop ? " (okruh)" : " tam a späť"}: ${formatDistance(facts?.m ?? trip.distance_m)} a ${facts?.ascentM ?? trip.ascent_m} m stúpania, chôdza bez prestávok trvá asi ${formatDuration(facts?.min ?? trip.duration_min)}.`,
  ];
  const startEle = trip.start.ele_m;
  // The goal's own height wins over the terrain model's top, which can miss a sharp summit.
  const top = Math.max(trip.max_ele_m ?? 0, trip.destination.ele_m ?? 0) || null;
  if (startEle !== null && top !== null && top > startEle) {
    walk.push(`Štart je vo výške ${Math.round(startEle)} m n. m., najvyšší bod trasy ${Math.round(top)} m n. m.`);
  }
  if (trip.marked_share >= 0.9) walk.push("Takmer celá trasa vedie po značených turistických chodníkoch.");
  else if (trip.marked_share < 0.5) walk.push("Časť trasy vedie mimo značených chodníkov, mapa v mobile sa zíde.");
  if (trip.family_friendly) walk.push("Hodí sa aj pre rodiny s deťmi.");
  out.push(walk.join(" "));

  // Where it is and what the walk passes.
  const place: string[] = [];
  // G13: "v oblasti" takes the genitive; the catch-all region has no form, so no sentence.
  const region = trip.region_name ? regionGenitive(trip.region_name) : null;
  // The region sentence is in the lead now (17 Dec 2026); kept here only when the lead has none.
  if (region && !lead) {
    // F12: no "cieľ leží v chránenom území X": the area came from a region bounding box, not a polygon test (wrong for e.g. Trenčiansky hrad).
    place.push(`Výlet je v oblasti ${region}.`);
  }
  const goal = trip.destination.name.toLowerCase();
  // Places the first paragraph already named are not named again.
  const seen = new Set([goal, ...nearGoal.slice(0, 3).map((p) => p.name.toLowerCase())]);
  const passes: string[] = [];
  const side: string[] = [];
  // Best known first (pop), so the names people search for come up (17 Dec 2026: more on the first page).
  const byPop = [...detail.pois].sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0));
  for (const p of byPop) {
    if (!p.name || p.kind === "obcerstvenie" || p.kind === "ihrisko") continue;
    if (p.detour_min !== null) {
      const k = p.name.toLowerCase();
      if (p.detour_min <= 30 && side.length < 3 && !seen.has(k) && !(k.length > 3 && (goal.includes(k) || k.includes(goal)))) {
        seen.add(k);
        side.push(labelled(p.kind, p.name));
      }
      continue;
    }
    const key = p.name.toLowerCase();
    if (seen.has(key)) continue;
    // G13: the goal itself ("hrad Pajštún" for the goal "Hrad Pajštún") is not on the way to it.
    if (key.length > 3 && (goal.includes(key) || key.includes(goal))) continue;
    seen.add(key);
    passes.push(labelled(p.kind, p.name));
    if (passes.length === 6) break;
  }
  if (passes.length) place.push(`Po ceste: ${list(passes)}.`);
  if (side.length) place.push(`Kúsok bokom od trasy: ${list(side)}.`);
  const foodNames = [...new Set(byPop.filter((p) => p.detour_min === null && p.name && (p.kind === "obcerstvenie" || p.kind === "chata")).map((p) => p.name))];
  if (foodNames.length) place.push(`Na trase sa dá aj občerstviť: ${list(foodNames.slice(0, 3))}${foodNames.length > 3 ? " a ďalšie" : ""}.`);
  else if (detail.pois.some((p) => p.detour_min === null && (p.kind === "obcerstvenie" || p.kind === "chata"))) place.push("Na trase sa dá aj občerstviť.");
  const marks = /Po (.+) značke\./.exec(trip.description ?? "");
  if (marks) place.push(`Ide sa po ${marks[1]} turistickej značke.`);
  if (place.length) out.push(place.join(" "));

  // Getting there.
  const there: string[] = [];
  const p = trip.parking;
  if (p) {
    const fee = p.fee === true ? " (platené)" : p.fee === false ? " (zadarmo)" : "";
    there.push(
      p.walk_m < 100
        ? `Parkovať sa dá priamo pri štarte${p.name ? `, na parkovisku ${p.name}` : ""}${fee}.`
        : `Najbližšie parkovisko${p.name ? ` (${p.name})` : ""} je ${formatWalk(p.walk_m)} od štartu${fee}.`
    );
  }
  // The stop and its distance as "Dobré vedieť" gives them (lib/tripAnswers.ts transitTeaser): the trip file's own
  // number measured to another point, and the page said "50 m" and "6 m" for one stop (walk-through, 23 Dec 2026).
  const near = stopsByWalk(detail.transitStops ?? [])[0];
  const t = near ? { mode: near.mode, name: near.name, walk_m: near.join?.walk_m ?? near.distance_m } : trip.transit;
  if (t) {
    const [by, stop] = BY[t.mode];
    there.push(`${by}: ${stop} ${t.name} je ${formatWalk(t.walk_m)} od štartu.`);
  }
  if (detail.fees.some((f) => f.kind === "vstupne")) there.push("Na trase sa platí vstupné.");
  // G4: the yearly rule itself (never today's status), so it is in the text crawlers read.
  if (detail.closures.length) {
    there.push(
      `Sezónna uzávera: ${detail.closures.map((c) => `${closureManager(c)} každý rok od ${closurePeriod(c)}`).join("; ").replace(/\.?$/, ".")} Stav v deň výletu ukazuje upozornenie na tejto stránke.`
    );
  }
  if (there.length) out.push(there.join(" "));

  return out;
}

/** What the goal is, by kind, as the lead says it ("vyhliadka", "hrad"…). */
const KIND_WORD: Record<TripDetail["destination"]["kind"], string> = {
  vrchol: "vrch",
  vyhliadka: "vyhliadka",
  hrad: "hrad",
  vodopad: "vodopád",
  pleso: "pleso",
  jaskyna: "jaskyňa",
  chata: "chata",
  roklina: "roklina",
  ine: "",
};

/** One honest line per kind on what waits at the goal; nothing that the data can't back. */
const KIND_LINE: Partial<Record<TripDetail["destination"]["kind"], string>> = {
  vyhliadka: "Odmenou je výhľad do okolia.",
  hrad: "Pri hrade si nechajte čas aj na prehliadku.",
  jaskyna: "Do jaskyne sa chodí na prehliadky v určených časoch, overte si ich pred cestou.",
  vodopad: "Najviac vody padá na jar a po dažďoch.",
  chata: "Na chate sa dá oddýchnuť, otváracie hodiny si overte vopred.",
};

/** The opening sentences: what the goal is, how high, in which area (17 Dec 2026, Peter: the first page needs real information). */
export function leadSentences(trip: TripDetail): string | null {
  const d = trip.destination;
  const word = KIND_WORD[d.kind];
  const name = d.name;
  // "Hrad Devín" already says "hrad": no "hrad Hrad Devín".
  const named = !word || name.toLowerCase().includes(word.slice(0, 4)) ? name : `${word} ${name}`;
  const region = trip.region_name ? regionGenitive(trip.region_name) : null;
  const ele = d.ele_m ? ` (${Math.round(d.ele_m)} m n. m.)` : "";
  const parts = [`Cieľom výletu je ${named}${ele}${region ? ` v oblasti ${region}` : ""}.`];
  const line = KIND_LINE[d.kind];
  if (line) parts.push(line);
  return parts.join(" ");
}

const MAX_DESCRIPTION = 155;

/** The search-result text: the trip's facts in one line, under about 160 characters where it can. */
// The answers come first (29 Nov 2026): Search Console showed page-1 results with no clicks whose text
// only said "Parkovanie, vlak, …" without saying where. Now: where to park and whether it's free,
// the nearest stop and how far, a closure note, and only then the generic line, dropped first when long.
export function metaDescription(trip: TripDetail, facts: string): string {
  const start = trip.variant_of ? ` zo štartu ${trip.start.name}` : "";
  const where = trip.region_name ? ` (${trip.region_name})` : "";
  const head = `${trip.name}${start}${where}: ${facts}.`;
  const p = trip.parking;
  const park = p
    ? `Parkovisko ${p.walk_m <= 150 ? "pri štarte" : `${formatWalk(p.walk_m)} od štartu`}${p.fee === false ? ", zadarmo" : p.fee ? ", platené" : ""}.`
    : null;
  const t = trip.transit;
  // Some stop names come with an empty part from the timetable ("Brezová pod Bradlom,,RD").
  const ride = t ? `${BY[t.mode][0]}: ${t.name.replace(/\s*,[\s,]*/g, ", ")}, ${formatWalk(t.walk_m)} od štartu.` : null;
  const closed = trip.closure_rule_ids.length ? "Pozor na sezónnu uzáveru." : null;
  const late = "Kedy najneskôr vyraziť a stihnúť návrat za svetla.";
  // Search results cut at about 155 characters: drop the least useful part first.
  const tries = [
    [park, ride, closed, late],
    [park, ride, closed],
    [park, closed, late],
    [park, ride],
    [park, closed],
    [ride, closed],
    [park],
    [ride],
    [closed],
    [late],
  ];
  for (const parts of tries) {
    const tail = parts.filter(Boolean).join(" ");
    if (!tail) continue;
    if (head.length + 1 + tail.length <= MAX_DESCRIPTION) return `${head} ${tail}`;
  }
  return head;
}
