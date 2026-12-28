"use client";

import { useSyncExternalStore } from "react";
import { fromDevice, leaveAccount, toDevice } from "@/lib/accountSyncState";
import type { DeviceLists } from "@/lib/accountSyncState";
import { cancelEveFor, eveToCancel, planKey, routesLeft, readSavedGone, readSavedTrips, tripCacheName, writeSavedGone, writeSavedTrips } from "@/lib/savedTrips";
import { runSync } from "@/lib/syncCore";
import type { DeviceState } from "@/lib/syncCore";
import type { CheckAnswer, SyncAnswer, SyncRequest } from "@/lib/syncMerge";
import { readVisits, readVisitsGone, writeVisits, writeVisitsGone } from "@/lib/visits";

// Account sync in the browser: reads the device's lists, exchanges them with /api/sync and writes
// back what changed. The merge itself lives in lib/syncCore.ts and lib/accountSyncState.ts.

const KEY = "turuj-sync";

/** `rev`: the account's version after the last full exchange, for the quick "anything new?" (outside review A62). */
interface Memory { account: string; synced: DeviceState["synced"]; at: number | null; rev?: number }
export interface SyncStatus { state: "off" | "ok" | "failed"; busy: boolean; at: number | null }

const emptySynced = (): DeviceState["synced"] => ({ plans: {}, visits: {} });

function readMemory(account: string): Memory {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? "null") as Memory | null;
    // Another account signed in on this device: its items left first (leavePrevious), so start from nothing.
    if (m && m.account === account && m.synced?.plans && m.synced?.visits) return m;
  } catch {
    // Unreadable memory counts as none.
  }
  return { account, synced: emptySynced(), at: null };
}

function writeMemory(m: Memory) {
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    // Storage full / blocked: the next sync sends everything again, which is safe.
  }
}

function readLists(): DeviceLists {
  return { trips: readSavedTrips(), savedGone: readSavedGone(), visits: readVisits(), visitsGone: readVisitsGone() };
}

function differs(state: DeviceState["plans"], synced: Record<string, number>): boolean {
  return state.some((i) => synced[i.key] !== i.at);
}

function needsSyncWith(synced: DeviceState["synced"], lists: DeviceLists): boolean {
  const state = toDevice(lists, synced);
  return differs(state.plans, synced.plans) || differs(state.visits, synced.visits);
}

/** True when something on this device is not yet known to the account (or another account was the last one here). */
export function needsSync(account: string): boolean {
  let m: Memory | null = null;
  try {
    m = JSON.parse(localStorage.getItem(KEY) ?? "null") as Memory | null;
  } catch {
    m = null;
  }
  if (!m || m.account !== account || !m.synced?.plans || !m.synced?.visits) return true;
  return needsSyncWith(m.synced, readLists());
}

/** When the last exchange of this account finished, or null. */
export function lastSyncAt(account: string): number | null {
  return readMemory(account).at;
}

/** The state before anything is known. One object, so the server render and the first client render get the same snapshot. */
const OFF: SyncStatus = { state: "off", busy: false, at: null };
let status: SyncStatus = OFF;
const listeners = new Set<() => void>();

function setStatus(next: Partial<SyncStatus>) {
  status = { ...status, ...next };
  for (const l of listeners) l();
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => status,
    () => OFF,
  );
}

/** Nobody is signed in (any more). */
export function syncOff() {
  setStatus({ state: "off", busy: false });
}

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`sync ${status}`);
  }
}

async function post(req: SyncRequest): Promise<SyncAnswer> {
  const r = await fetch("/api/sync", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
  if (!r.ok) throw new HttpError(r.status);
  return (await r.json()) as SyncAnswer;
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The account this device last synced with, and what it held, when that is not `account`. */
function previousAccount(account: string): Memory | null {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? "null") as Memory | null;
    if (m && typeof m.account === "string" && m.account !== account && m.synced?.plans && m.synced?.visits) return m;
  } catch {
    // Unreadable memory: nothing is known about an earlier account.
  }
  return null;
}

/**
 * Someone else signs in on this device (outside review A16, 6 Dec 2026): the previous account's
 * trips and visits leave the device first, so they never upload into this one.
 */
async function leavePrevious(account: string) {
  const prev = previousAccount(account);
  if (!prev) return;
  const lists = readLists();
  const { lists: out, removedSlugs } = leaveAccount(lists, prev.synced);
  for (const t of lists.trips) if (t.eve === true && !out.trips.includes(t)) void cancelEveFor(planKey(t));
  writeSavedTrips(out.trips);
  writeSavedGone(out.savedGone);
  writeVisits(out.visits);
  writeVisitsGone(out.visitsGone);
  // Forget the previous account here, so a sync that fails now does not run this again on the new account's items.
  writeMemory({ account, synced: emptySynced(), at: null });
  for (const slug of removedSlugs) {
    try {
      await caches.delete(tripCacheName(slug));
    } catch {
      // No Cache API (old browser / insecure context): only the record is removed.
    }
  }
}

/** Nothing to send and the account's version known: ask "anything new?" first. True when nothing is. */
async function nothingNew(account: string, memory: Memory): Promise<boolean> {
  if (typeof memory.rev !== "number" || needsSync(account)) return false;
  const r = await fetch("/api/sync", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ check: memory.rev }) });
  if (!r.ok) throw new HttpError(r.status);
  const a = (await r.json()) as Partial<CheckAnswer>;
  return a.same === true;
}

async function exchange(account: string) {
  await leavePrevious(account);
  const memory = readMemory(account);
  if (await nothingNew(account, memory)) {
    const at = Date.now();
    writeMemory({ ...memory, at });
    return at;
  }
  const startLists = readLists();
  const before = toDevice(startLists, memory.synced);
  let rev: number | undefined;
  const result = await runSync(before, async (req) => {
    const a = await post(req);
    rev = typeof a.rev === "number" ? a.rev : undefined;
    return a;
  });
  const now = readLists();
  const out = fromDevice(result, before, now);
  // Only what changed is written, so a quiet sync fires no events.
  if (!same(out.lists.trips, now.trips)) writeSavedTrips(out.lists.trips);
  if (!same(out.lists.savedGone, now.savedGone)) writeSavedGone(out.lists.savedGone);
  if (!same(out.lists.visits, now.visits)) writeVisits(out.lists.visits);
  if (!same(out.lists.visitsGone, now.visitsGone)) writeVisitsGone(out.lists.visitsGone);
  const at = Date.now();
  // A change made here while the exchange ran is not in that version: then no shortcut next time.
  const settled = !needsSyncWith(out.synced, readLists());
  writeMemory({ account, synced: out.synced, at, ...(settled && rev !== undefined ? { rev } : {}) });
  // Reminders follow what another device did (outside review, Dec 2026): a plan deleted there, or moved to another
  // day or time, must not remind of the old day here. A moved plan gets its new reminder when it is next opened.
  for (const key of eveToCancel(now.trips, out.lists.trips)) void cancelEveFor(key);
  // The offline copy belongs to the route: only when its last plan went (a plan key is not a route, review B37).
  for (const slug of routesLeft(out.removed, out.lists.trips)) {
    try {
      await caches.delete(tripCacheName(slug));
    } catch {
      // No Cache API (old browser / insecure context): only the record is removed.
    }
  }
  return at;
}

let running: Promise<void> | null = null;
let again: string | null = null;

/**
 * Looks whether another device changed something: syncs unless an exchange is running or the last one
 * finished less than `ms` ago. For the quiet triggers (the tab comes back, Moje výlety is open).
 */
export function syncIfOlder(account: string, ms: number): void {
  if (running || retryWait(readFailed(account), Date.now()) > 0) return;
  const at = lastSyncAt(account);
  if (at === null || Date.now() - at > ms) void syncNow(account);
}

const FAILED_KEY = "turuj-sync-failed";
/** After a failed exchange the automatic triggers wait 15 min, doubling with each failure up to 6 h (outside review A19). */
const RETRY_FIRST_MS = 15 * 60_000;
const RETRY_MAX_MS = 6 * 3600_000;

interface Failed { account: string; at: number; n: number }

function readFailed(account: string): Failed | null {
  try {
    const f = JSON.parse(localStorage.getItem(FAILED_KEY) ?? "null") as Failed | null;
    return f && f.account === account && typeof f.at === "number" && typeof f.n === "number" ? f : null;
  } catch {
    return null;
  }
}

function noteFailure(account: string, failed: boolean) {
  try {
    if (!failed) return localStorage.removeItem(FAILED_KEY);
    const n = (readFailed(account)?.n ?? 0) + 1;
    localStorage.setItem(FAILED_KEY, JSON.stringify({ account, at: Date.now(), n }));
  } catch {
    // Storage blocked: every trigger tries again, as before.
  }
}

/** How long the automatic triggers still wait after failures, in ms (0: go). */
export function retryWait(f: Failed | null, now: number): number {
  if (!f) return 0;
  const wait = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** Math.min(f.n - 1, 10));
  return Math.max(0, f.at + wait - now);
}

/**
 * Syncs now. One exchange at a time: a call during one makes it run once more afterwards. After a
 * failure the automatic triggers wait (retryWait) instead of sending the same failing request on
 * every page load; `force` (the "Skúsiť znova" button) goes at once.
 */
export function syncNow(account: string, force = false): Promise<void> {
  if (!force && !running && retryWait(readFailed(account), Date.now()) > 0) return Promise.resolve();
  if (running) {
    again = account;
    return running;
  }
  // No signal (on the trail, say) is not a failure: the "online" event and the next page load try again.
  if (navigator.onLine === false) return Promise.resolve();
  running = (async () => {
    let next: string | null = account;
    while (next) {
      const who: string = next;
      again = null;
      setStatus({ busy: true });
      try {
        const at = await exchange(who);
        noteFailure(who, false);
        setStatus({ state: "ok", at });
      } catch (e) {
        // 401: the session ended, the account is signed out. Signal lost on the way: not a failure, it runs again later.
        if (e instanceof HttpError && e.status === 401) setStatus({ state: "off" });
        else if (navigator.onLine !== false) {
          noteFailure(who, true);
          setStatus({ state: "failed" });
        }
      }
      next = again;
    }
    setStatus({ busy: false });
  })().finally(() => {
    running = null;
  });
  return running;
}
