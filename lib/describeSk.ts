import { formatDistance, formatDuration, formatWalk, POI_LABEL } from "@/lib/format";
import type { Town, TripDetail } from "@/lib/tripSchema";
import type { TrailDetail } from "@/lib/types";
import { townFrom } from "@/lib/townNames";
import { regionGenitive } from "@/lib/regionNames";
import { closurePeriod, closureManager } from "@/lib/closures";
import type { WalkFacts } from "@/lib/walkFacts";
import { isShortVisit } from "@/lib/tripAnswers";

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
}

/** The "O výlete" paragraphs, each a few sentences; empty facts are left out. */
export function aboutTrip({ trip, detail, town, driveMin, walk: facts }: AboutInput): string[] {
  const out: string[] = [];
  const loop = trip.route === "okruh";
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
  if (region) {
    // F12: no "cieľ leží v chránenom území X": the area came from a region bounding box, not a polygon test (wrong for e.g. Trenčiansky hrad).
    place.push(`Výlet je v oblasti ${region}.`);
  }
  const goal = trip.destination.name.toLowerCase();
  const seen = new Set([goal]);
  const passes: string[] = [];
  for (const p of detail.pois) {
    if (p.detour_min !== null || !p.name || p.kind === "obcerstvenie" || p.kind === "ihrisko") continue;
    const key = p.name.toLowerCase();
    if (seen.has(key)) continue;
    // G13: the goal itself ("hrad Pajštún" for the goal "Hrad Pajštún") is not on the way to it.
    if (key.length > 3 && (goal.includes(key) || key.includes(goal))) continue;
    seen.add(key);
    passes.push(`${POI_LABEL[p.kind].toLowerCase()} ${p.name}`);
    if (passes.length === 4) break;
  }
  if (passes.length) place.push(`Po ceste: ${list(passes)}.`);
  const food = detail.pois.some((p) => p.detour_min === null && (p.kind === "obcerstvenie" || p.kind === "chata"));
  if (food) place.push("Na trase sa dá aj občerstviť.");
  if (place.length) out.push(place.join(" "));

  // Getting there.
  const there: string[] = [];
  if (town && driveMin !== null && driveMin > 0) {
    there.push(`${townFrom("sk", town.id, town.name).replace(/^z/, "Z")} je to autom asi ${formatDuration(driveMin)}.`);
  }
  const p = trip.parking;
  if (p) {
    const fee = p.fee === true ? " (platené)" : p.fee === false ? " (zadarmo)" : "";
    there.push(
      p.walk_m < 100
        ? `Parkovať sa dá priamo pri štarte${p.name ? `, na parkovisku ${p.name}` : ""}${fee}.`
        : `Najbližšie parkovisko${p.name ? ` (${p.name})` : ""} je ${formatWalk(p.walk_m)} od štartu${fee}.`
    );
  }
  const t = trip.transit;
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
