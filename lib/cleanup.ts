import type { D1Like } from "@/lib/d1";
import { utcDay } from "@/lib/dayBudget";
import { closeOutFinishedMonths } from "@/lib/visitStore";
import { wallClock } from "@/lib/zoned";

// Hourly clean-up on the cron (worker.ts), so the database keeps only what /sukromie says it keeps:
// email codes that stopped working, sessions past their end, and messages from "Napíšte nám" /
// "Nahlásiť chybu" a year after they came, and the load test's made-up ratings. A table that doesn't exist yet is fine.

export const FEEDBACK_KEEP_DAYS = 365;
/** Sync deletion marks are kept this long. */
export const SYNC_TOMBSTONE_DAYS = 90;

export function cleanupStatements(now = Date.now()): string[] {
  const feedbackBefore = new Date(now - FEEDBACK_KEEP_DAYS * 86400_000).toISOString();
  return [
    `DELETE FROM login_code WHERE expires < ${now}`,
    `DELETE FROM account_session WHERE expires < ${now}`,
    `DELETE FROM feedback WHERE at < '${feedbackBefore}'`,
    // Ratings the load test (scripts/load-test.mjs) left on the live site; real raters' ids never start so.
    `DELETE FROM review WHERE reviewer LIKE 'loadtest-%'`,
    // Daily budgets (lib/dayBudget.ts) of days that are over: per-visitor router and forecast counts too.
    `DELETE FROM day_budget WHERE day < '${utcDay(now)}'`,
    // Sync's deletion marks after 90 days (outside review A50): every device has long caught up, and
    // they counted toward an account's 300 plans, so a long-time account stopped taking new ones.
    `DELETE FROM account_item WHERE gone = 1 AND at < ${now - SYNC_TOMBSTONE_DAYS * 86400_000}`,
  ];
}

export async function cleanup(db: D1Like, now = Date.now()): Promise<number> {
  let n = 0;
  // Last month's visits into its totals (lib/visitStore.ts, A29).
  const w = wallClock(now);
  await closeOutFinishedMonths(db, `${w.y}-${String(w.mo).padStart(2, "0")}`).catch(() => undefined);
  for (const sql of cleanupStatements(now)) {
    try {
      const r = (await db.prepare(sql).run()) as { meta?: { changes?: number } };
      n += r?.meta?.changes ?? 0;
    } catch {
      // "no such table": nothing of that kind stored yet.
    }
  }
  return n;
}
