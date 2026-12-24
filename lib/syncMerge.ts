// The merge rule for account sync (saved trips and visits across devices), kept pure so the server
// (lib/syncStore.ts) and the tests share it. Per item the newest change wins by a millisecond
// timestamp `at`; a deletion stays as a tombstone (`gone`) so it reaches the other devices; and
// nothing is dropped silently: an item that fails the checks is skipped, never stored.

import type { VisitHow } from "@/lib/visits";
import type { TripStop } from "@/lib/tripStops";

export type SyncKind = "plan" | "visit";
/** One item as it travels: `body` is absent when the sender only states which version it has. */
export interface WireItem { key: string; at: number; gone?: true; body?: unknown }
/** `check`: the account's version (rev) the device last saw; a request with only that asks "anything new?" (outside review A62). */
export interface SyncRequest { partial?: boolean; plans?: WireItem[]; visits?: WireItem[]; check?: number }
export interface KindAnswer { send: WireItem[]; want: string[]; at: Record<string, number> }
/** `rev`: the account's version after this exchange (absent from servers before review A62). */
export interface SyncAnswer { ok: true; now: number; more: boolean; plans: KindAnswer; visits: KindAnswer; rev?: number }
/** The answer to a `check` request: `same` when nothing changed since that version. */
export interface CheckAnswer { ok: true; same: boolean; rev: number }
/** What the server holds for one item, without the body. */
export interface Held { at: number; gone: boolean; size: number }

export const MAX_PLANS = 300;
export const MAX_VISITS = 3000;
/** Characters of one plan's JSON. The largest trip file is 46 kB (25 Nov 2026); a saved plan adds the height profile and stays under about 150 kB. Was 600 kB before outside review A19. */
export const MAX_PLAN_BODY = 300_000;
/** Characters of one visit's JSON: a visit with its start place and up to 20 stops. */
export const MAX_VISIT_BODY = 6_000;
/** Characters of one request: the device's budget of bodies, or one plan over it, and every item named without its body. Was 2 MB before outside review A19. */
export const MAX_REQUEST = 800_000;
/** Characters of bodies in one answer; the rest comes on the next round. */
export const SEND_BUDGET = 300_000;

const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
/** A plan's key: the route's slug, or for one more plan of the same route the slug, "--" and a short base-36 stamp (C235). */
const PLAN_KEY = /^[a-z0-9][a-z0-9-]{0,119}(--[0-9a-z]{1,12})?$/;
// The key of a visit holds the route walked, which can be "<slug>/okruh" for a loop.
const VISIT_KEY = /^[pm]:[A-Za-z0-9:_/-]{1,160}$/;
/** The route of a visit: a trip's own slug, or that slug and "/okruh" for the loop ("/vlastna": a custom route there). Empty when the visitor did not know which route it was. */
const ROUTE = /^[a-z0-9][a-z0-9-]{0,119}(\/okruh|\/vlastna)?$/;
/** The day of a visit: a full day, a year, a year and season (sp, su, au, wi), or empty when not known. */
export const VISIT_DATE = /^(\d{4}(-(\d{2}-\d{2}|sp|su|au|wi))?)?$/;
/** Plan fields that describe one device only (offline copy, evening reminder, forecast copy). */
const DEVICE_ONLY = ["offline", "eve", "weather"];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const round100m = (n: number) => Math.round(n * 1000) / 1000;
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length >= 1 && v.length <= max;

function cleanStop(raw: unknown): TripStop | null {
  if (!isObject(raw)) return null;
  const { id, name, min, way, at } = raw;
  if (!text(id, 160) || !text(name, 120)) return null;
  if (typeof min !== "number" || !Number.isInteger(min) || min < 0 || min > 600) return null;
  const stop: TripStop = { id, name, min };
  if (way === "tam" || way === "spat" || way === "oboje") stop.way = way;
  if (typeof at === "string" && /^\d{2}:\d{2}$/.test(at)) stop.at = at;
  return stop;
}

/** A normalised copy of how a visit went (start place, way of travel, kids, stops), or undefined when nothing valid is left. */
export function cleanHow(raw: unknown): VisitHow | undefined {
  if (!isObject(raw)) return undefined;
  const how: VisitHow = {};
  const s = raw.start;
  if (isObject(s) && typeof s.lat === "number" && typeof s.lon === "number" && Number.isFinite(s.lat) && Number.isFinite(s.lon) && Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180 && text(s.label, 120)) {
    how.start = { lat: round100m(s.lat), lon: round100m(s.lon), label: s.label };
  }
  if (raw.travel === "car" || raw.travel === "transit") how.travel = raw.travel;
  if (typeof raw.withKids === "boolean") how.withKids = raw.withKids;
  if (Array.isArray(raw.stops) && raw.stops.length <= 20) {
    const stops = raw.stops.map(cleanStop).filter((x): x is TripStop => x !== null);
    if (stops.length) how.stops = stops;
  }
  return Object.keys(how).length ? how : undefined;
}

/** A normalised copy of one incoming item, or null when it is not valid. */
export function cleanItem(kind: SyncKind, raw: unknown, now: number): WireItem | null {
  return cleanItemText(kind, raw, now)?.item ?? null;
}

/**
 * cleanItem with the body's JSON as it will be stored, made once (outside review A19, 6 Dec 2026):
 * the size check and the database write share the same text.
 */
export function cleanItemText(kind: SyncKind, raw: unknown, now: number): { item: WireItem; text: string | null } | null {
  if (!isObject(raw)) return null;
  const { key, at } = raw;
  if (typeof key !== "string" || !(kind === "plan" ? PLAN_KEY : VISIT_KEY).test(key)) return null;
  if (typeof at !== "number" || !Number.isInteger(at) || at <= 0) return null;
  // A phone with a wrong clock must not win for ever.
  const clamped = Math.min(at, now);
  if (raw.gone === true) return { item: { key, at: clamped, gone: true }, text: null };
  if (raw.body === undefined) return { item: { key, at: clamped }, text: null };
  if (!isObject(raw.body)) return null;
  const b = raw.body;
  if (kind === "plan") {
    if (typeof b.slug !== "string" || !SLUG.test(b.slug)) return null;
    // The first plan of a route has no `key` and travels under its slug; any other names its own key, made from the slug.
    if (b.key === undefined ? b.slug !== key : b.key !== key || !key.startsWith(`${b.slug}--`)) return null;
    const body: Record<string, unknown> = { ...b };
    for (const f of DEVICE_ONLY) delete body[f];
    const json = JSON.stringify(body);
    if (json.length > MAX_PLAN_BODY) return null;
    return { item: { key, at: clamped, body }, text: json };
  }
  const { slug, route, name, date, from } = b;
  // The place can be empty: a plan saved before visits existed does not know its place yet.
  if (typeof slug !== "string" || (slug !== "" && !SLUG.test(slug))) return null;
  // "Neviem, ktorou trasou": no route, and then the place is what says where the visit was.
  if (typeof route !== "string" || !(ROUTE.test(route) || (route === "" && slug !== ""))) return null;
  if (typeof name !== "string" || name.length < 1 || name.length > 200) return null;
  if (typeof date !== "string" || !VISIT_DATE.test(date)) return null;
  if (from !== "plan" && from !== "manual") return null;
  // A `how` that is not fit is dropped alone; the visit itself still counts.
  const how = cleanHow(b.how);
  const body = { slug, route, name, date, from, ...(how ? { how } : {}) };
  const json = JSON.stringify(body);
  if (json.length > MAX_VISIT_BODY) return null;
  return { item: { key, at: clamped, body }, text: json };
}

/**
 * Compares what a device lists with what the server holds. `store` is what the client wins (to be
 * written), `sendKeys` what the server wins (to go back), `want` the keys where the client is newer
 * but only named its version, so it must send the body.
 */
export function decide(client: WireItem[], held: Map<string, Held>, partial: boolean): { store: WireItem[]; sendKeys: string[]; want: string[] } {
  const newest = new Map<string, WireItem>();
  for (const c of client) {
    const prev = newest.get(c.key);
    if (!prev || c.at > prev.at) newest.set(c.key, c);
  }
  const store: WireItem[] = [];
  const sendKeys: string[] = [];
  const want: string[] = [];
  for (const c of newest.values()) {
    const h = held.get(c.key);
    if (!h || c.at > h.at) {
      if (c.gone || c.body !== undefined) store.push(c);
      else want.push(c.key);
    } else if (c.at < h.at) sendKeys.push(c.key);
  }
  if (!partial) {
    // A held tombstone is not sent to a device that never had the item: it needs nothing.
    for (const [key, h] of held) if (!newest.has(key) && !h.gone) sendKeys.push(key);
  }
  return { store, sendKeys, want };
}
