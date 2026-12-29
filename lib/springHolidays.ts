/**
 * The spring-holidays page /tipy/jarne-prazdniny (C65; Peter picked design C on 28 Dec 2026): trips near the
 * visitor's town, kept up through all three holiday weeks, with no question about which week is theirs.
 * One address every year (research 06 §8.1, register A03): next year only SPRING_WEEKS changes.
 */
import type { DestinationKind } from "@/lib/tripSchema";

/** The 2027 weeks by region (MŠVVaM schedule for 2026/27, as reported by startitup.sk and noviny.sk). */
export const SPRING_YEAR = 2027;
export const SPRING_WEEKS = [
  { from: "02-15", to: "02-19", kraje: "Banskobystrický, Žilinský a Trenčiansky kraj" },
  { from: "02-22", to: "02-26", kraje: "Košický a Prešovský kraj" },
  { from: "03-01", to: "03-05", kraje: "Bratislavský, Nitriansky a Trnavský kraj" },
] as const;

/** Towns the page offers, biggest first (the first is the one shown before the visitor's own is known). */
export const SPRING_TOWNS = ["bratislava", "kosice", "presov", "zilina", "nitra", "banska-bystrica", "trnava", "trencin", "martin", "poprad"];

export const SPRING_TILES = 6;
/** A trip with kids on a weekday in February: within an hour by car, a walk families manage, below the real snow. */
const MAX_DRIVE_MIN = 60;
const MAX_WALK_MIN = 150;
const MAX_ELE_M = 1100;
/** Nature walks only: gorges have ladders and ice in winter; wild caves are where bats sleep; castles and the rest are
 *  for the town pages. */
const KINDS: DestinationKind[] = ["vrchol", "vyhliadka", "chata", "pleso", "vodopad"];

export interface SpringCandidate {
  kids: boolean;
  kind: DestinationKind;
  carMin: number;
  walkMin: number;
  maxEleM: number | null;
  /** The trip has any closure rule: left out, so the page never needs "check the dates first". */
  hasClosure: boolean;
}

export function fitsSpring(c: SpringCandidate): boolean {
  return (
    c.kids &&
    !c.hasClosure &&
    KINDS.includes(c.kind) &&
    c.carMin <= MAX_DRIVE_MIN &&
    c.walkMin <= MAX_WALK_MIN &&
    (c.maxEleM === null || c.maxEleM <= MAX_ELE_M)
  );
}

/** "15. 2." from "02-15". */
export function dayMonth(md: string): string {
  const [m, d] = md.split("-").map(Number);
  return `${d}. ${m}.`;
}

/** "15.–19. 2." (same month) or "27. 2.–3. 3.". */
export function dayRange(from: string, to: string): string {
  const [fm, fd] = from.split("-").map(Number);
  const [tm] = to.split("-").map(Number);
  return fm === tm ? `${fd}.–${dayMonth(to)}` : `${dayMonth(from)}–${dayMonth(to)}`;
}
