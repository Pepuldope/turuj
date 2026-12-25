import { accountDb } from "@/lib/auth";
import { ACCOUNT_BYTES, SYNC_WRITES, returnBudget, takeBudget } from "@/lib/dayBudget";
import { MAX_PLANS, MAX_VISITS, SEND_BUDGET, cleanItemText, decide } from "@/lib/syncMerge";
import type { CheckAnswer, Held, KindAnswer, SyncAnswer, SyncKind, SyncRequest, WireItem } from "@/lib/syncMerge";

// Account sync on the server (see lib/syncMerge.ts for the rule): one call carries what a device
// has, stores what is newer than the server's copy and answers with what the device is missing.
// Tables are made by lib/auth.ts (account_item).

const WRITE_CHUNK = 20;
const READ_CHUNK = 50;

// A device still on the previous version changes a visit and sends it back without `how`; that must not wipe the
// stored one, so a newer visit body without `how` takes the stored `how` along (one statement, no extra read).
const BODY = `CASE WHEN excluded.kind = 'visit' AND excluded.body IS NOT NULL AND json_extract(excluded.body, '$.how') IS NULL AND json_extract(account_item.body, '$.how') IS NOT NULL THEN json_set(excluded.body, '$.how', json(json_extract(account_item.body, '$.how'))) ELSE excluded.body END`;

interface Row { key: string; at: number; gone: number; body: string | null }

const empty = (): KindAnswer => ({ send: [], want: [], at: {} });

/** The part of one kind's merge that happens before bodies are read for the answer. */
interface Merged { answer: KindAnswer; sendKeys: string[]; held: Map<string, Held> }

/** What one sync call may still write: rows today (SYNC_WRITES) and bytes held by the account (ACCOUNT_BYTES). */
interface Room { writes: number; bytes: number; maxBytes: number }

async function mergeKind(d: NonNullable<Awaited<ReturnType<typeof accountDb>>>, accountId: string, kind: SyncKind, raw: unknown, partial: boolean, now: number, max: number, room: Room): Promise<Merged> {
  const answer = empty();
  // Items past the cap are ignored, not an error: the rest of the list still counts.
  const items: WireItem[] = [];
  const sentAt = new Map<WireItem, number>();
  const texts = new Map<WireItem, string | null>();
  if (Array.isArray(raw)) {
    for (const r of raw) {
      const clean = cleanItemText(kind, r, now);
      if (!clean) continue;
      items.push(clean.item);
      sentAt.set(clean.item, (r as { at: number }).at);
      texts.set(clean.item, clean.text);
    }
  }
  const list = items.slice(0, max);
  const rows = await d.prepare(`SELECT key, at, gone, COALESCE(length(body), 0) AS size FROM account_item WHERE account = ? AND kind = ?`).bind(accountId, kind).all<{ key: string; at: number; gone: number; size: number }>();
  const held = new Map<string, Held>(rows.results.map((r) => [r.key, { at: r.at, gone: r.gone === 1, size: r.size }]));
  const { store, sendKeys, want } = decide(list, held, partial);
  answer.want = want;

  // Live items count toward the cap, not deletion marks (outside review A50, 6 Dec 2026); marks go after 90 days (lib/cleanup.ts).
  let count = [...held.values()].filter((h) => !h.gone).length;
  const writes: { item: WireItem; body: string | null }[] = [];
  for (const item of store) {
    const had = held.get(item.key);
    const wasLive = !!had && !had.gone;
    // A full account takes no new live items; existing ones still update, and deletions always go through.
    if (!item.gone && !wasLive && count >= max) continue;
    // Deleting what the account never had writes nothing: the device drops its own mark once answered.
    if (item.gone && !had) continue;
    // Outside review A1, A2 (6 Dec 2026): a day's writes and the account's size are capped, so one
    // account can't spend the site's free 100k row writes or fill the database. What doesn't fit is
    // refused like an item past the cap, and the device sends it again on a later sync.
    if (room.writes <= 0) break;
    const body = item.gone ? null : (texts.get(item) ?? JSON.stringify(item.body));
    const grow = (body?.length ?? 0) - (held.get(item.key)?.size ?? 0);
    if (grow > 0 && room.bytes + grow > room.maxBytes) continue;
    if (!item.gone && !wasLive) count++;
    else if (item.gone && wasLive) count--;
    room.writes--;
    room.bytes += grow;
    writes.push({ item, body });
  }
  const upsert = `INSERT INTO account_item (account, kind, key, at, gone, body) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (account, kind, key) DO UPDATE SET at = excluded.at, gone = excluded.gone, body = ${BODY} WHERE excluded.at > account_item.at`;
  for (let i = 0; i < writes.length; i += WRITE_CHUNK) {
    await d.batch(
      writes.slice(i, i + WRITE_CHUNK).map(({ item: w, body }) => d.prepare(upsert).bind(accountId, kind, w.key, w.at, w.gone ? 1 : 0, body)),
    );
  }
  // An `at` the server clamped is told back, so the device can correct its copy.
  const wanted = new Set(want);
  const written = new Set(writes.map((w) => w.item));
  const refused = new Set(store.filter((s) => !written.has(s)).map((s) => s.key));
  for (const item of list) if (item.at !== sentAt.get(item) && !wanted.has(item.key) && !refused.has(item.key)) answer.at[item.key] = item.at;
  return { answer, sendKeys, held };
}

/** Takes what a device has and answers with what it is missing (bodies in rounds of at most SEND_BUDGET characters). */
export async function syncAccount(...args: Parameters<typeof syncAccountText>): Promise<SyncAnswer> {
  return JSON.parse(await syncAccountText(...args)) as SyncAnswer;
}

/** A body in the answer that is filled in from its stored text, never parsed and written out again. */
const STORED = "\u0000";

/**
 * syncAccount's answer as JSON text, for /api/sync (outside review A19, 6 Dec 2026): bodies go out
 * as the database holds them, so up to SEND_BUDGET characters are not parsed and serialised again.
 */
export async function syncAccountText(
  accountId: string,
  req: SyncRequest,
  now = Date.now(),
  max: Record<SyncKind, number> = { plan: MAX_PLANS, visit: MAX_VISITS },
  caps: { writes: number; bytes: number } = { writes: SYNC_WRITES, bytes: ACCOUNT_BYTES },
): Promise<string> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  const partial = req.partial === true;
  const scope = `sync:${accountId}`;
  // The version as it stood before anything was read (outside review, Dec 2026): read after the merge, it could
  // include another device's write that this answer doesn't hold, and then "anything new?" said no.
  const revBefore = await readRev(d, accountId);
  const held = await d.prepare(`SELECT COALESCE(SUM(length(body)), 0) AS bytes FROM account_item WHERE account = ?`).bind(accountId).first<{ bytes: number }>();
  // The day's writes are reserved before anything is written and the unused part given back after
  // (outside review, Dec 2026): counting afterwards let parallel calls all see the same room, and a call
  // that failed half-way was never counted. A call that fails keeps its whole reservation.
  const asked = (Array.isArray(req.plans) ? Math.min(req.plans.length, max.plan) : 0) + (Array.isArray(req.visits) ? Math.min(req.visits.length, max.visit) : 0);
  const reserved = await takeBudget(d, scope, Math.min(asked, caps.writes), caps.writes, now);
  const room: Room = { writes: reserved, bytes: held?.bytes ?? 0, maxBytes: caps.bytes };
  const plans = await mergeKind(d, accountId, "plan", req.plans, partial, now, max.plan, room);
  const visits = await mergeKind(d, accountId, "visit", req.visits, partial, now, max.visit, room);
  const spent = reserved - room.writes;
  await returnBudget(d, scope, room.writes, now);
  // Anything written: the account's version moves on, so other devices' "anything new?" says yes. This device
  // is told the version from before, so its own next check syncs once more rather than missing a change.
  if (spent > 0) await d.prepare(`INSERT INTO account_rev (account, rev) VALUES (?, 1) ON CONFLICT (account) DO UPDATE SET rev = rev + 1`).bind(accountId).run();
  const rev = revBefore;

  // Pick what fits the budget from the sizes already known, then read just those bodies.
  let used = 0;
  let more = false;
  const picked: { kind: SyncKind; keys: string[] }[] = [];
  for (const [kind, m] of [["plan", plans], ["visit", visits]] as const) {
    const keys: string[] = [];
    for (const key of m.sendKeys) {
      if (used > SEND_BUDGET) {
        more = true;
        break;
      }
      keys.push(key);
      used += m.held.get(key)?.size ?? 0;
    }
    picked.push({ kind, keys });
  }
  const stored: string[] = [];
  for (const { kind, keys } of picked) {
    const out = kind === "plan" ? plans.answer : visits.answer;
    const got = new Map<string, Row>();
    for (let i = 0; i < keys.length; i += READ_CHUNK) {
      const part = keys.slice(i, i + READ_CHUNK);
      const rows = await d
        .prepare(`SELECT key, at, gone, body FROM account_item WHERE account = ? AND kind = ? AND key IN (${part.map(() => "?").join(",")})`)
        .bind(accountId, kind, ...part)
        .all<Row>();
      for (const r of rows.results) got.set(r.key, r);
    }
    for (const key of keys) {
      const r = got.get(key);
      if (!r) continue;
      if (r.gone === 1 || r.body === null) out.send.push({ key, at: r.at, gone: true });
      else out.send.push({ key, at: r.at, body: `${STORED}${stored.push(r.body) - 1}` });
    }
  }
  const answer: SyncAnswer = { ok: true, now, more, plans: plans.answer, visits: visits.answer, rev };
  // Keys and the rest are checked text without a backslash, so only a placeholder can read "\u0000<n>".
  return JSON.stringify(answer).replace(/"\\u0000(\d+)"/g, (_, i: string) => stored[Number(i)]);
}

async function readRev(d: NonNullable<Awaited<ReturnType<typeof accountDb>>>, accountId: string): Promise<number> {
  return (await d.prepare(`SELECT rev FROM account_rev WHERE account = ?`).bind(accountId).first<{ rev: number }>())?.rev ?? 0;
}

/**
 * "Anything new since version `rev`?" for a device with nothing to send (outside review A62): one row
 * read instead of every item of the account, which Moje výlety asked for every 20 s.
 */
export async function checkAccount(accountId: string, rev: number): Promise<CheckAnswer> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  const now = await readRev(d, accountId);
  return { ok: true, same: now === rev, rev: now };
}

/** Totals for /statistiky: accounts with something saved, live plans and live visits. Nothing per account. */
export async function syncTotals(): Promise<{ accounts: number; plans: number; visits: number } | null> {
  const d = await accountDb().catch(() => null);
  if (!d) return null;
  const row = await d
    .prepare(`SELECT COUNT(DISTINCT account) AS accounts, COALESCE(SUM(kind = 'plan'), 0) AS plans, COALESCE(SUM(kind = 'visit'), 0) AS visits FROM account_item WHERE gone = 0`)
    .first<{ accounts: number; plans: number; visits: number }>();
  return { accounts: row?.accounts ?? 0, plans: row?.plans ?? 0, visits: row?.visits ?? 0 };
}

