// Calm reminders during a walk (C10 B, Peter 2026-10-29: "make it not spam you and be chill").
// At most two per trip, both planned when the group turns them on in the trail screen:
//   turn:   when it's time to be at the goal to get back before dark (dropped once they are there),
//   sunset: 45 minutes before sunset, if the trip hasn't been ended.
// The phone gets nothing else. Kept in the D1 database; a Cloudflare cron (worker.ts) sends them.
import type { D1Like } from "@/lib/d1";
import { clockShort } from "@/lib/zoned";
import { newVapidKeys, sendPush } from "@/lib/webPush";
import type { PushSub, VapidKeys } from "@/lib/webPush";
import { EVE_MAX_AHEAD_MS, eveMessage } from "@/lib/eve";
import type { EveJob } from "@/lib/eve";
import { fetchForecast } from "@/lib/met";
import { apnsEndpoint, isApnsSub, sendApns } from "@/lib/apns";
import type { ApnsConfig, ApnsSub } from "@/lib/apns";
import { checkWatch, newWatch, parseWatch } from "@/lib/weatherWatch";

export type ReminderKind = "turn" | "sunset";
export const REMINDER_KINDS: readonly ReminderKind[] = ["turn", "sunset"];
/** The evening before the trip (lib/eve.ts): planned and cancelled on its own, apart from the walk's two. */
const EVE = "eve";
/** The forecast watch of a plan with the evening reminder on (lib/weatherWatch.ts): `at` is its next check. */
const WX = "wx";
/** A watch check the cron missed is still worth doing a few hours late. */
const WX_STALE_MS = 6 * 3600_000;
/** Watch checks one run makes at most: each parses a forecast, and the run has 10 ms of CPU. */
export const MAX_WATCH_PER_RUN = 8;
/** A weather alert that did not go out is tried again this much later. */
const RETRY_MS = 20 * 60_000;
/** How long before sunset the sunset reminder comes. */
export const SUNSET_LEAD_MIN = 45;
/** A reminder further ahead than this is not about today's walk. */
const MAX_AHEAD_MS = 16 * 3600_000;
/** The cron runs every 5 minutes: send what falls due before the next run, a little early beats late. */
const SEND_AHEAD_MS = 150_000;
/** A reminder this late (the cron missed it) is useless: drop it quietly. */
const STALE_MS = 30 * 60_000;
/** The evening-before reminder is still welcome a few hours after 19:00, so a queue of them can spread over many runs. */
const EVE_STALE_MS = 3 * 3600_000;
/**
 * Outgoing calls one cron run may make (the free Workers plan allows 50 subrequests, and every D1 call
 * counts too: outside review A17, 6 Dec 2026, a run fitted about 23 reminders, not 50). A push is one
 * call, an evening reminder two (its forecast). Seven are kept for the database work around them.
 */
export const CALLS_PER_RUN = 43;
/** Reminders a run took this long ago and never finished go back to the queue. */
const CLAIM_MS = 2 * 60_000;
/** At most this many reminders are claimed in one run; what is left waits five minutes. */
export const MAX_SENDS_PER_RUN = 40;

/** Trips one phone may have reminders for at once: a family planning a few weekends fits, a script filling the queue doesn't. */
export const MAX_TRIPS_PER_PHONE = 8;

/** True when this phone already holds reminders for MAX_TRIPS_PER_PHONE other trips (this one may always be re-planned). */
async function phoneFull(db: D1Like, endpoint: string, slug: string): Promise<boolean> {
  const row = await db.prepare(`SELECT COUNT(DISTINCT slug) AS n FROM push_plan WHERE endpoint = ? AND slug != ?`).bind(endpoint, slug).first<{ n: number }>();
  return (row?.n ?? 0) >= MAX_TRIPS_PER_PHONE;
}

const staleMs = (kind: string) => (kind === EVE ? EVE_STALE_MS : STALE_MS);

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS push_plan (endpoint TEXT NOT NULL, slug TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, sub TEXT NOT NULL, message TEXT NOT NULL, PRIMARY KEY (endpoint, slug, kind)) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS push_plan_at ON push_plan (at)`,
  // Reminders a run has taken to send, with when it took them. A run the CPU limit stops leaves its rows here, and
  // the next run puts them back after CLAIM_MS (outside review, Dec 2026: they were deleted first and lost).
  `CREATE TABLE IF NOT EXISTS push_sending (endpoint TEXT NOT NULL, slug TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, sub TEXT NOT NULL, message TEXT NOT NULL, claimed INTEGER NOT NULL, PRIMARY KEY (endpoint, slug, kind)) WITHOUT ROWID`,
  // The VAPID key pair the site signs its messages with: made on first use, never leaves the database.
  `CREATE TABLE IF NOT EXISTS push_key (id INTEGER PRIMARY KEY, jwk TEXT NOT NULL)`,
];

async function ensure(db: D1Like) {
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
}

export async function vapidKeys(db: D1Like): Promise<VapidKeys> {
  await ensure(db);
  const row = await db.prepare(`SELECT jwk FROM push_key WHERE id = 1`).first<{ jwk: string }>();
  if (row) return { privateJwk: JSON.parse(row.jwk) };
  const fresh = await newVapidKeys();
  // Two first calls at once: the first insert wins, both read it back.
  await db.prepare(`INSERT OR IGNORE INTO push_key (id, jwk) VALUES (1, ?)`).bind(JSON.stringify(fresh.privateJwk)).run();
  const kept = await db.prepare(`SELECT jwk FROM push_key WHERE id = 1`).first<{ jwk: string }>();
  return { privateJwk: JSON.parse(kept!.jwk) };
}

export interface Message {
  title: string;
  body: string;
  /** Opened when the notification is tapped. */
  url: string;
  /** Same tag: a newer one replaces the older on the phone instead of stacking. */
  tag: string;
  /** Comes through Focus on iPhone (Apple push only; the app's own reminders decide on the phone). */
  urgent?: boolean;
}

/** The texts, written here and not by the page, so a reminder always reads the same. */
export function messageFor(kind: ReminderKind | "test", name: string, slug: string, at: number, lang: "sk" | "en"): Message {
  const url = `${lang === "en" ? "/en" : ""}/ulozene?na-trase=${encodeURIComponent(slug)}`;
  const tag = `turuj-${slug}`;
  const sk = lang === "sk";
  if (kind === "turn")
    return {
      title: sk ? `Čas na návrat · ${name}` : `Time to head back · ${name}`,
      body: sk
        ? "Ak chcete byť späť za svetla, je čas otočiť sa. Ak už idete dole, všetko je v poriadku."
        : "To be back before dark, it's time to turn around. If you're already on your way back, all good.",
      url,
      tag,
    };
  if (kind === "sunset")
    return {
      title: sk ? `Slnko zapadá o ${clockShort(at + SUNSET_LEAD_MIN * 60_000)}` : `Sunset at ${clockShort(at + SUNSET_LEAD_MIN * 60_000)}`,
      body: sk ? "Ak ste ešte na trase, majte poruke čelovku." : "If you're still on the trail, keep a head torch handy.",
      url,
      tag,
    };
  return {
    title: sk ? "Pripomienky sú zapnuté" : "Reminders are on",
    body: sk ? "Počas výletu vám napíšeme najviac dvakrát: kedy sa otočiť a pred západom slnka." : "During the trip we'll write at most twice: when to turn back and before sunset.",
    url,
    tag: `${tag}-test`,
  };
}

/** Trip names come from the page: keep them short and plain. */
export function cleanName(name: unknown): string {
  return String(name ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 60);
}

export interface PlanItem {
  kind: ReminderKind;
  at: number;
}

/** Replaces this trip's reminders for this phone. Items in the past or too far ahead are dropped. */
export async function planReminders(db: D1Like, sub: PushSub, slug: string, name: string, items: PlanItem[], lang: "sk" | "en", now = Date.now()) {
  await ensure(db);
  const keep = items.filter((i) => REMINDER_KINDS.includes(i.kind) && i.at > now && i.at < now + MAX_AHEAD_MS).slice(0, REMINDER_KINDS.length);
  if (keep.length > 0 && (await phoneFull(db, sub.endpoint, slug))) return 0;
  await db.batch([
    db.prepare(`DELETE FROM push_plan WHERE endpoint = ? AND slug = ? AND kind != ?`).bind(sub.endpoint, slug, EVE),
    ...keep.map((i) =>
      db
        .prepare(`INSERT OR REPLACE INTO push_plan (endpoint, slug, kind, at, sub, message) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(sub.endpoint, slug, i.kind, i.at, JSON.stringify(sub), JSON.stringify(messageFor(i.kind, name, slug, i.at, lang)))
    ),
  ]);
  return keep.length;
}

/** Drops reminders: one kind (the goal was reached: no "turn back") or all of the trip's (ended). */
export async function cancelReminders(db: D1Like, endpoint: string, slug: string, kind?: ReminderKind) {
  await ensure(db);
  if (kind) await db.prepare(`DELETE FROM push_plan WHERE endpoint = ? AND slug = ? AND kind = ?`).bind(endpoint, slug, kind).run();
  else await db.prepare(`DELETE FROM push_plan WHERE endpoint = ? AND slug = ? AND kind != ?`).bind(endpoint, slug, EVE).run();
}

/** The evening-before reminder for this phone and trip. The message column holds the job; the text is made when it is sent. */
/** `watch` false: the person turned weather alerts off on /nastavenia, so no forecast watch comes with it. */
export async function planEve(db: D1Like, sub: PushSub, job: EveJob, at: number, now = Date.now(), watch = true): Promise<boolean> {
  await ensure(db);
  await db.prepare(`DELETE FROM push_plan WHERE endpoint = ? AND slug = ? AND kind = ?`).bind(sub.endpoint, job.slug, EVE).run();
  if (!(at > now && at < now + EVE_MAX_AHEAD_MS)) return false;
  if (await phoneFull(db, sub.endpoint, job.slug)) return false;
  await db
    .prepare(`INSERT OR REPLACE INTO push_plan (endpoint, slug, kind, at, sub, message) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(sub.endpoint, job.slug, EVE, at, JSON.stringify(sub), JSON.stringify(job))
    .run();
  if (watch) await planWatch(db, sub, job, now);
  else await cancelWatch(db, sub.endpoint, job.slug);
  return true;
}

export async function cancelEve(db: D1Like, endpoint: string, slug: string) {
  await ensure(db);
  await db.prepare(`DELETE FROM push_plan WHERE endpoint = ? AND slug = ? AND kind IN (?, ?)`).bind(endpoint, slug, EVE, WX).run();
}

/**
 * Watches the forecast for a plan (lib/weatherWatch.ts). For the web it comes with the evening reminder; the iPhone
 * app plans that reminder on the phone and asks for the watch alone, with its Apple push token.
 */
export async function planWatch(db: D1Like, sub: PushSub | ApnsSub, job: EveJob, now = Date.now()): Promise<boolean> {
  await ensure(db);
  const endpoint = endpointOf(sub);
  await db.prepare(`DELETE FROM push_plan WHERE endpoint = ? AND slug = ? AND kind = ?`).bind(endpoint, job.slug, WX).run();
  const w = newWatch(job, now);
  if (!w || job.from > now + EVE_MAX_AHEAD_MS + 24 * 3600_000) return false;
  if (await phoneFull(db, endpoint, job.slug)) return false;
  await db
    .prepare(`INSERT OR REPLACE INTO push_plan (endpoint, slug, kind, at, sub, message) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(endpoint, job.slug, WX, w.at, JSON.stringify(sub), JSON.stringify(w.watch))
    .run();
  return true;
}

export async function cancelWatch(db: D1Like, endpoint: string, slug: string) {
  await ensure(db);
  await db.prepare(`DELETE FROM push_plan WHERE endpoint = ? AND slug = ? AND kind = ?`).bind(endpoint, slug, WX).run();
}

export const endpointOf = (sub: PushSub | ApnsSub) => (isApnsSub(sub) ? apnsEndpoint(sub) : sub.endpoint);

/** MET asks places at 2 decimals (~1 km, like /api/weather): nearby trips share one cached answer. */
export async function eveText(job: EveJob): Promise<string> {
  const forecast = await fetchForecast(job.lat.toFixed(2), job.lon.toFixed(2), "");
  return JSON.stringify(eveMessage(job, forecast));
}

interface Row {
  endpoint: string;
  slug: string;
  kind: string;
  at: number;
  sub: string;
  message: string;
}

/** "Turn back" first, then the sunset one, then the evening before: a queue never pushes the urgent ones out (A18). */
const KIND_ORDER = `CASE kind WHEN 'turn' THEN 0 WHEN 'sunset' THEN 1 WHEN 'eve' THEN 2 ELSE 3 END`;

/**
 * The cron's job: send what is due, forget what is stale or whose phone unsubscribed. Stale rows go in
 * one delete and due ones are claimed in one more (A17), so the run's calls go to the pushes; a send that
 * failed, or that the call budget did not reach, goes back in the table while it is still fresh.
 */
export async function sendDue(db: D1Like, now = Date.now(), apns: ApnsConfig | null = null): Promise<{ sent: number; dropped: number }> {
  await ensure(db);
  const stale = await db
    .prepare(`DELETE FROM push_plan WHERE (kind NOT IN (?, ?) AND at < ?) OR (kind = ? AND at < ?) OR (kind = ? AND at < ?) RETURNING endpoint`)
    .bind(EVE, WX, now - STALE_MS, EVE, now - EVE_STALE_MS, WX, now - WX_STALE_MS)
    .all();
  const dropped0 = stale.results.length;
  // One batch: what a stopped run left goes back, then this run takes its share into push_sending.
  const cols = `endpoint, slug, kind, at, sub, message`;
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO push_plan (${cols}) SELECT ${cols} FROM push_sending WHERE claimed < ?`).bind(now - CLAIM_MS),
    db.prepare(`DELETE FROM push_sending WHERE claimed < ?`).bind(now - CLAIM_MS),
    db
      .prepare(
        `INSERT OR IGNORE INTO push_sending (${cols}, claimed) SELECT ${cols}, ? FROM push_plan WHERE at <= ? ORDER BY ${KIND_ORDER}, at LIMIT ${MAX_SENDS_PER_RUN}`
      )
      .bind(now, now + SEND_AHEAD_MS),
    db.prepare(`DELETE FROM push_plan WHERE (endpoint, slug, kind) IN (SELECT endpoint, slug, kind FROM push_sending WHERE claimed = ?)`).bind(now),
  ]);
  const due = await db.prepare(`SELECT ${cols} FROM push_sending WHERE claimed = ?`).bind(now).all<Row>();
  const rows = due.results.sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.at - b.at);
  if (rows.length === 0) return { sent: 0, dropped: dropped0 };
  const keys = await vapidKeys(db);
  let sent = 0;
  let dropped = dropped0;
  let calls = 0;
  const back: Row[] = [];
  const gone = new Set<string>();
  let watched = 0;
  for (const r of rows) {
    if (gone.has(r.endpoint)) {
      dropped++;
      continue;
    }
    const cost = r.kind === EVE || r.kind === WX ? 2 : 1;
    if (calls + cost > CALLS_PER_RUN || (r.kind === WX && watched >= MAX_WATCH_PER_RUN)) {
      back.push(r);
      continue;
    }
    calls += cost;
    if (r.kind === WX) {
      watched++;
      const w = parseWatch(r.message);
      // An app's watch with no Apple key set (yet): nothing could be sent, so no forecast is asked either.
      if (!w || w.job.from <= now || (!apns && isApnsSub(JSON.parse(r.sub)))) {
        dropped++;
        continue;
      }
      const job = w.job;
      const forecast = await fetchForecast(job.lat.toFixed(2), job.lon.toFixed(2), "");
      const step = checkWatch(w, forecast, now);
      let watch = step.watch;
      let next = step.next;
      if (step.alert) {
        const got = await deliver(r.sub, { ...step.alert, urgent: job.from - now <= 24 * 3600_000 }, keys, apns, db, now);
        if (got === "ok") {
          sent++;
          console.log("[push] weather alert sent");
        } else if (got === "gone") {
          gone.add(r.endpoint);
          continue;
        } else {
          // Not delivered: as if this check had not happened, try again at the next run.
          watch = w;
          next = now + RETRY_MS < job.from ? now + RETRY_MS : null;
        }
      }
      if (next !== null) back.push({ ...r, at: next, message: JSON.stringify(watch) });
      continue;
    }
    let text = r.message;
    if (r.kind === EVE) {
      try {
        text = await eveText(JSON.parse(r.message) as EveJob);
      } catch {
        dropped++;
        continue;
      }
    }
    const got = await deliver(r.sub, JSON.parse(text) as Message, keys, apns, db, now);
    if (got === "ok") {
      sent++;
      if (r.kind === EVE) console.log("[push] eve sent");
    } else if (got === "gone") gone.add(r.endpoint);
    else if (r.at >= now - staleMs(r.kind)) back.push(r);
    else dropped++;
  }
  const writes = [
    ...back.map((r) =>
      db
        .prepare(`INSERT OR IGNORE INTO push_plan (endpoint, slug, kind, at, sub, message) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(r.endpoint, r.slug, r.kind, r.at, r.sub, r.message)
    ),
    ...[...gone].map((e) => db.prepare(`DELETE FROM push_plan WHERE endpoint = ?`).bind(e)),
    // Done with this run's share: sent, dropped or put back above.
    db.prepare(`DELETE FROM push_sending WHERE claimed = ?`).bind(now),
  ];
  await db.batch(writes);
  return { sent, dropped };
}

function kindRank(kind: string): number {
  return kind === "turn" ? 0 : kind === "sunset" ? 1 : kind === EVE ? 2 : 3;
}

/** One message to one phone: web push, or Apple push for the iPhone app (nothing is sent there without its key). */
async function deliver(subJson: string, m: Message, keys: VapidKeys, apns: ApnsConfig | null, db: D1Like, now: number): Promise<"ok" | "gone" | "failed"> {
  const sub = JSON.parse(subJson) as PushSub | ApnsSub;
  if (isApnsSub(sub)) return apns ? sendApns(sub, m, !!m.urgent, apns, db, now) : "failed";
  // The web's notifications have no Focus level: only the text goes.
  const web: Message = { title: m.title, body: m.body, url: m.url, tag: m.tag };
  return sendPush(sub, JSON.stringify(web), keys, now);
}
