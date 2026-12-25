import type { D1Like } from "@/lib/d1";

// Daily budgets kept in the site's one D1 database (outside review A1, A3, 6 Dec 2026). The free plan
// has hard daily caps shared by everything: 100,000 row writes and 100 emails. Per-minute limiters
// (lib/routeGuard.ts) slow one visitor down, but a script, or one signed-in account, could still spend a
// whole day's cap in minutes and switch off sign-in, sync and reminders for everyone until midnight UTC.
// So the costly things are also counted per UTC day, per scope ("mail:all", "mail:to:<hash of the email>", "sync:<account>").

const SCHEMA = `CREATE TABLE IF NOT EXISTS day_budget (day TEXT NOT NULL, scope TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, scope)) WITHOUT ROWID`;
const ready = new WeakMap<D1Like, Promise<unknown>>();

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

async function table(d: D1Like): Promise<void> {
  let p = ready.get(d);
  if (!p) {
    p = d.prepare(SCHEMA).run();
    ready.set(d, p);
    p.catch(() => ready.delete(d));
  }
  await p;
}

/** How much of `cap` is left today for this scope. */
export async function budgetLeft(d: D1Like, scope: string, cap: number, now = Date.now()): Promise<number> {
  await table(d);
  const row = await d.prepare(`SELECT n FROM day_budget WHERE day = ?1 AND scope = ?2`).bind(utcDay(now), scope).first<{ n: number }>();
  return Math.max(0, cap - (row?.n ?? 0));
}

/** Adds `by` to today's count for this scope and answers the new total. The first count of a day clears earlier days. */
export async function spendBudget(d: D1Like, scope: string, by = 1, now = Date.now()): Promise<number> {
  await table(d);
  const day = utcDay(now);
  const row = await d
    .prepare(`INSERT INTO day_budget (day, scope, n) VALUES (?1, ?2, ?3) ON CONFLICT (day, scope) DO UPDATE SET n = n + ?3 RETURNING n`)
    .bind(day, scope, by)
    .first<{ n: number }>();
  const n = row?.n ?? by;
  if (n === by && scope.endsWith(":all")) await d.prepare(`DELETE FROM day_budget WHERE day < ?1`).bind(day).run();
  return n;
}

/**
 * Takes up to `want` of today's `cap` for this scope in one statement and answers how much it got (0 when
 * the cap is already reached). Past the cap nothing is written at all, so a counter can't spend the
 * database writes it guards, and parallel calls can't both see the same room: each one's share is
 * counted before it does anything. Give back what wasn't used with returnBudget.
 */
export async function takeBudget(d: D1Like, scope: string, want: number, cap: number, now = Date.now()): Promise<number> {
  if (want <= 0 || cap <= 0) return 0;
  await table(d);
  const day = utcDay(now);
  const row = await d
    .prepare(`INSERT INTO day_budget (day, scope, n) VALUES (?1, ?2, ?3) ON CONFLICT (day, scope) DO UPDATE SET n = n + ?3 WHERE n < ?4 RETURNING n`)
    .bind(day, scope, want, cap)
    .first<{ n: number }>();
  if (!row) return 0;
  if (row.n === want && scope.endsWith(":all")) await d.prepare(`DELETE FROM day_budget WHERE day < ?1`).bind(day).run();
  const got = Math.max(0, want - Math.max(0, row.n - cap));
  // The count may now stand above the cap by what this call couldn't get: put that back straight away.
  if (got < want) await returnBudget(d, scope, want - got, now);
  return got;
}

/** Gives back part of what takeBudget took (a call that wrote less than it reserved). */
export async function returnBudget(d: D1Like, scope: string, by: number, now = Date.now()): Promise<void> {
  if (by <= 0) return;
  await table(d);
  await d.prepare(`UPDATE day_budget SET n = MAX(0, n - ?3) WHERE day = ?1 AND scope = ?2`).bind(utcDay(now), scope, by).run();
}

/** One more for this scope today; false (and nothing written) once `cap` is reached. */
export async function takeOne(d: D1Like, scope: string, cap: number, now = Date.now()): Promise<boolean> {
  return (await takeBudget(d, scope, 1, cap, now)) === 1;
}

const salts = new Map<string, string>();

/** Today's random key for the counters that name a person: one row of the day (scope "salt"), gone with the day. */
async function daySalt(d: D1Like, day: string): Promise<string> {
  const known = salts.get(day);
  if (known) return known;
  await table(d);
  const fresh = Array.from(crypto.getRandomValues(new Uint16Array(3))).reduce((a, b) => a * 65536 + b, 0);
  // Whoever writes first wins; everybody then reads the same key.
  await d.prepare(`INSERT OR IGNORE INTO day_budget (day, scope, n) VALUES (?1, 'salt', ?2)`).bind(day, fresh).run();
  const row = await d.prepare(`SELECT n FROM day_budget WHERE day = ?1 AND scope = 'salt'`).bind(day).first<{ n: number }>();
  const salt = String(row?.n ?? fresh);
  salts.clear();
  salts.set(day, salt);
  return salt;
}

/**
 * A counter's scope for one person (an email or an IP address): a hash with today's random key, never the address itself
 * (outside review, Dec 2026: addresses sat in plain text for up to a day, also after the account was deleted). The key
 * goes with the day's rows, so after that a count can't be tied to anyone.
 */
export async function personScope(d: D1Like, kind: string, who: string, now = Date.now()): Promise<string> {
  const day = utcDay(now);
  const salt = await daySalt(d, day);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}|${who.trim().toLowerCase()}`));
  return `${kind}:${Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Emails a day: the free plan sends 100; a few are kept back for other mail. */
export const MAIL_ALL = 90;
/** Codes to one address a day (a person who lost five codes can still use the password or Google). */
export const MAIL_TO = 5;
/** Codes asked from one address (IPv4, or an IPv6 /64) a day: a whole class behind one school address still fits. */
export const MAIL_FROM = 20;

/**
 * Counts one code email; false when it must not go out today. The per-address and per-sender caps are
 * checked before the site-wide one, so one sender can't use up everyone's emails. Without the database
 * nothing is counted (local dev).
 */
export async function spendMail(d: D1Like | null, to: string, from: string, now = Date.now()): Promise<boolean> {
  if (!d) return true;
  if (!(await takeOne(d, await personScope(d, "mail:to", to, now), MAIL_TO, now))) return false;
  if (!(await takeOne(d, await personScope(d, "mail:from", from, now), MAIL_FROM, now))) return false;
  return takeOne(d, "mail:all", MAIL_ALL, now);
}

/** Row writes one account's sync may make in a day: a busy day of planning is a few hundred. */
export const SYNC_WRITES = 2000;
/** Bytes one account may keep in synced plans and visits together (a plan is usually under 50 kB). */
export const ACCOUNT_BYTES = 8_000_000;
