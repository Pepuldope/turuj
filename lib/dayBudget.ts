import type { D1Like } from "@/lib/d1";

// Daily budgets kept in the site's one D1 database (outside review A1, A3, 6 Dec 2026). The free plan
// has hard daily caps shared by everything: 100,000 row writes and 100 emails. Per-minute limiters
// (lib/routeGuard.ts) slow one visitor down, but a script, or one signed-in account, could still spend a
// whole day's cap in minutes and switch off sign-in, sync and reminders for everyone until midnight UTC.
// So the costly things are also counted per UTC day, per scope ("mail:all", "mail:to:<email>", "sync:<account>").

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
  if ((await spendBudget(d, `mail:to:${to}`, 1, now)) > MAIL_TO) return false;
  if ((await spendBudget(d, `mail:from:${from}`, 1, now)) > MAIL_FROM) return false;
  return (await spendBudget(d, "mail:all", 1, now)) <= MAIL_ALL;
}

/** Row writes one account's sync may make in a day: a busy day of planning is a few hundred. */
export const SYNC_WRITES = 2000;
/** Bytes one account may keep in synced plans and visits together (a plan is usually under 50 kB). */
export const ACCOUNT_BYTES = 8_000_000;
