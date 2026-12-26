import { personScope, takeBudget } from "@/lib/dayBudget";
import { getDb } from "@/lib/d1";
import type { D1Like } from "@/lib/d1";

// Accounts (Peter, 2026-10-30: "Google + email code", then "just a password is fine"). A person
// signs up with name, email and password (the email proved by a 6-digit code), and signs in with
// the password, Google, or a code sent to their email. Passwords are stored only as salted PBKDF2
// hashes (see PW_ROUNDS). The browser keeps a random session token in
// an httpOnly cookie; the database keeps only its SHA-256, so a copy of the database can't sign
// anyone in. Tables live in the site's one D1 database (lib/d1.ts).

export const SESSION_COOKIE = "turuj_s";
/** How long one sign-in lasts. */
export const SESSION_DAYS = 180;
/** How long an emailed code works, and how many wrong tries it takes. */
export const CODE_MIN = 15;
export const CODE_TRIES = 5;
/** A new code for the same email only after this long (each one is an email from the free 100 a day). */
export const CODE_GAP_S = 60;

export interface Account {
  id: string;
  email: string;
  name: string | null;
  /** A team account: its browsers are left out of the visit counts (/statistiky). Only from currentAccount. */
  team?: boolean;
  /** May see the numbers on /statistiky (Peter 24 Dec 2026: not public). Granted only by another such account. Only from currentAccount. */
  stats?: boolean;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS account (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT, google TEXT UNIQUE, created TEXT NOT NULL, seen TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS account_session (token TEXT PRIMARY KEY, account TEXT NOT NULL, expires INTEGER NOT NULL) WITHOUT ROWID`,
  // Sign-ins per month and way, for /statistiky (Peter, 2026-10-30: "how many people sign in and register").
  `CREATE TABLE IF NOT EXISTS signin_month (month TEXT NOT NULL, method TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (month, method)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS login_code (email TEXT PRIMARY KEY, code TEXT NOT NULL, expires INTEGER NOT NULL, sent INTEGER NOT NULL, tries INTEGER NOT NULL) WITHOUT ROWID`,
  // Testers (school project: "active users" = 4 days in a month): signed-in accounts that pressed
  // "Chcem testovať", with the day of the first press, and the days they used the app (Bratislava dates only).
  `CREATE TABLE IF NOT EXISTS tester (account TEXT PRIMARY KEY, since TEXT NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS tester_day (account TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (account, day)) WITHOUT ROWID`,
  // Synced saved trips and visits (lib/syncStore.ts); a normal rowid table on purpose, because bodies are tens of kB.
  `CREATE TABLE IF NOT EXISTS account_item (account TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0, body TEXT, PRIMARY KEY (account, kind, key))`,
  // Goes up by one whenever a sync writes to the account, so an idle device can ask "anything new?" with one row read (outside review A62).
  `CREATE TABLE IF NOT EXISTS account_rev (account TEXT PRIMARY KEY, rev INTEGER NOT NULL) WITHOUT ROWID`,
];
// Columns added after the first tables; "duplicate column" on later runs is fine.
const ADD = [`ALTER TABLE account ADD COLUMN pw TEXT`, `ALTER TABLE account ADD COLUMN pw_fails INTEGER NOT NULL DEFAULT 0`, `ALTER TABLE account ADD COLUMN pw_locked INTEGER NOT NULL DEFAULT 0`, `ALTER TABLE account ADD COLUMN team INTEGER NOT NULL DEFAULT 0`, `ALTER TABLE account ADD COLUMN stats INTEGER NOT NULL DEFAULT 0`];
let ready: Promise<unknown> | null = null;

/** The database with the account tables ready; the sync store shares it. */
export async function accountDb(): Promise<D1Like | null> {
  const d = await getDb();
  if (!d) return null;
  ready ??= d
    .batch(SCHEMA.map((s) => d.prepare(s)))
    .then(() => Promise.all(ADD.map((s) => d.prepare(s).run().catch(() => undefined))))
    .catch((err) => {
      ready = null;
      throw err;
    });
  await ready;
  return d;
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A 6-digit code, every value equally likely. */
export function randomCode(): string {
  const a = new Uint32Array(1);
  // Reject the top sliver so 0-999,999 stay even.
  do crypto.getRandomValues(a);
  while (a[0] >= 4_294_000_000);
  return String(a[0] % 1_000_000).padStart(6, "0");
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

/** A plain, lower-cased email, or null. */
export function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const e = raw.trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

/** The token from the request's session cookie. */
export function sessionToken(req: Request): string | null {
  const cookie = req.headers.get("cookie") ?? "";
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([A-Za-z0-9_-]{20,})`));
  return m?.[1] ?? null;
}

export function sessionCookie(token: string, maxAgeS = SESSION_DAYS * 86400): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAgeS}; HttpOnly; Secure; SameSite=Lax`;
}

/** The signed-in account for this request, or null. */
export async function currentAccount(req: Request): Promise<Account | null> {
  const token = sessionToken(req);
  if (!token) return null;
  const d = await accountDb();
  if (!d) return null;
  const row = await d
    .prepare(`SELECT a.id, a.email, a.name, a.team, a.stats FROM account_session s JOIN account a ON a.id = s.account WHERE s.token = ? AND s.expires > ?`)
    .bind(await sha256(token), Date.now())
    .first<Omit<Account, "team" | "stats"> & { team: number; stats: number }>();
  return row ? { ...row, team: row.team === 1, stats: row.stats === 1 } : null;
}

/**
 * Lets the account with this email see /statistiky. Called only by an account that already may
 * (app/api/auth/stats-access). False when no account has the email: it must sign in once first.
 */
export async function grantStats(email: string): Promise<boolean> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  const row = await d.prepare(`SELECT id FROM account WHERE email = ?`).bind(email).first<{ id: string }>();
  if (!row) return false;
  await d.prepare(`UPDATE account SET stats = 1 WHERE id = ?`).bind(row.id).run();
  return true;
}

/** Marks the account as a team one (or not): its browsers stop being counted, see /statistiky. */
export async function setTeam(accountId: string, team: boolean): Promise<void> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  await d.prepare(`UPDATE account SET team = ? WHERE id = ?`).bind(team ? 1 : 0, accountId).run();
}

export type SignInMethod = "google" | "email" | "password";

/** A new session for the account; returns the token for the cookie. */
export async function startSession(accountId: string, method: SignInMethod): Promise<string> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  const token = randomToken();
  const now = Date.now();
  await d.batch([
    d.prepare(`INSERT INTO account_session (token, account, expires) VALUES (?, ?, ?)`).bind(await sha256(token), accountId, now + SESSION_DAYS * 86400_000),
    // Expired sessions of anyone go now and then, so the table stays small.
    d.prepare(`DELETE FROM account_session WHERE expires < ?`).bind(now),
    d.prepare(`UPDATE account SET seen = ? WHERE id = ?`).bind(new Date(now).toISOString(), accountId),
    d
      .prepare(`INSERT INTO signin_month (month, method, n) VALUES (?, ?, 1) ON CONFLICT (month, method) DO UPDATE SET n = n + 1`)
      .bind(new Date(now).toISOString().slice(0, 7), method),
  ]);
  return token;
}

/**
 * Deletes the account with its sessions, synced trips and any pending email code (/sukromie: "Zmazať účet").
 * Reviews carry only a random browser id, never the account, so nothing else points at it.
 */
export async function deleteAccount(account: Account): Promise<void> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  await d.batch([
    d.prepare(`DELETE FROM account_session WHERE account = ?`).bind(account.id),
    d.prepare(`DELETE FROM login_code WHERE email = ?`).bind(account.email),
    d.prepare(`DELETE FROM tester_day WHERE account = ?`).bind(account.id),
    d.prepare(`DELETE FROM tester WHERE account = ?`).bind(account.id),
    d.prepare(`DELETE FROM account_item WHERE account = ?`).bind(account.id),
    d.prepare(`DELETE FROM account_rev WHERE account = ?`).bind(account.id),
    d.prepare(`DELETE FROM account WHERE id = ?`).bind(account.id),
  ]);
}

/** The calendar day (YYYY-MM-DD) in Slovakia at this moment: what counts as "a day" for testers. */
export function bratislavaDay(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bratislava", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Marks the account as a tester (the first day is kept) and counts today as one of its days. Safe to repeat. */
export async function markTester(accountId: string, at: Date = new Date()): Promise<void> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  const day = bratislavaDay(at);
  await d.batch([
    d.prepare(`INSERT OR IGNORE INTO tester (account, since) VALUES (?, ?)`).bind(accountId, day),
    d.prepare(`INSERT OR IGNORE INTO tester_day (account, day) VALUES (?, ?)`).bind(accountId, day),
  ]);
}

/** Counts today for a signed-in account if (and only if) it is a tester: one cheap statement, nothing is written for anyone else or a second time in a day. */
export async function recordTesterDay(accountId: string, at: Date = new Date()): Promise<void> {
  const d = await accountDb();
  if (!d) return;
  await d
    .prepare(`INSERT OR IGNORE INTO tester_day (account, day) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM tester WHERE account = ?)`)
    .bind(accountId, bratislavaDay(at), accountId)
    .run();
}

export async function endSession(req: Request): Promise<void> {
  const token = sessionToken(req);
  const d = await accountDb();
  if (!token || !d) return;
  await d.prepare(`DELETE FROM account_session WHERE token = ?`).bind(await sha256(token)).run();
}

/** The account for this email (made on first sign-in); with Google, its id and name are kept too. */
export async function accountFor(email: string, google?: { sub: string; name: string | null }): Promise<Account> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  const now = new Date().toISOString();
  if (google) {
    const byGoogle = await d.prepare(`SELECT id, email, name FROM account WHERE google = ?`).bind(google.sub).first<Account>();
    if (byGoogle) return byGoogle;
  }
  const found = await d.prepare(`SELECT id, email, name FROM account WHERE email = ?`).bind(email).first<Account>();
  if (found) {
    if (google) {
      await d.prepare(`UPDATE account SET google = ?, name = COALESCE(name, ?) WHERE id = ?`).bind(google.sub, google.name, found.id).run();
      return { ...found, name: found.name ?? google.name };
    }
    return found;
  }
  const id = randomToken(12);
  await d
    .prepare(`INSERT INTO account (id, email, name, google, created, seen) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(id, email, google?.name ?? null, google?.sub ?? null, now, now)
    .run();
  return { id, email, name: google?.name ?? null };
}

export type CodeAsk = "ok" | "wait" | "no-db";

/** "wait" when a code went out to this email less than a minute ago; nothing is stored. */
export async function codeTooSoon(email: string): Promise<CodeAsk> {
  const d = await accountDb();
  if (!d) return "no-db";
  const prev = await d.prepare(`SELECT sent FROM login_code WHERE email = ?`).bind(email).first<{ sent: number }>();
  return prev && Date.now() - prev.sent < CODE_GAP_S * 1000 ? "wait" : "ok";
}

/**
 * Stores a new code for the email; "wait" when one went out less than a minute ago. Call it only once the
 * mail is sure to go out (lib/dayBudget.ts spendMail): a new code replaces the one already in the inbox.
 */
export async function newLoginCode(email: string, code: string): Promise<CodeAsk> {
  const soon = await codeTooSoon(email);
  if (soon !== "ok") return soon;
  const d = (await accountDb())!;
  const now = Date.now();
  await d.batch([
    d
      .prepare(`INSERT OR REPLACE INTO login_code (email, code, expires, sent, tries) VALUES (?, ?, ?, ?, 0)`)
      .bind(email, await sha256(`${email}:${code}`), now + CODE_MIN * 60_000, now),
    d.prepare(`DELETE FROM login_code WHERE expires < ?`).bind(now),
  ]);
  return "ok";
}

/** Drops this exact code again (its mail could not be sent), so no valid code exists that nobody received. */
export async function dropLoginCode(email: string, code: string): Promise<void> {
  const d = await accountDb();
  if (!d) return;
  await d.prepare(`DELETE FROM login_code WHERE email = ? AND code = ?`).bind(email, await sha256(`${email}:${code}`)).run();
}

export type CodeCheck = "ok" | "wrong" | "expired";

/**
 * Checks a typed code; a right one is used up, and too many wrong ones end it. Each check takes its try in
 * one statement before comparing (outside review A14, 6 Dec 2026: read, compare, then count let parallel
 * guesses all see 0 tries), and a right code is spent with a delete that must find it.
 */
export async function checkLoginCode(email: string, code: string): Promise<CodeCheck> {
  const d = await accountDb();
  if (!d) return "expired";
  const row = await d
    .prepare(`UPDATE login_code SET tries = tries + 1 WHERE email = ? AND expires >= ? AND tries < ? RETURNING code, tries`)
    .bind(email, Date.now(), CODE_TRIES)
    .first<{ code: string; tries: number }>();
  if (!row) return "expired";
  const hash = await sha256(`${email}:${code}`);
  if (row.code !== hash) return row.tries >= CODE_TRIES ? "expired" : "wrong";
  const used = await d.prepare(`DELETE FROM login_code WHERE email = ? AND code = ? RETURNING email`).bind(email, hash).first();
  return used ? "ok" : "expired";
}

/** A same-site path to come back to after signing in ("/trasa/x"), never another site. */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  // Browsers drop tabs and line breaks from an address, so "/\t/example.com" became "//example.com",
  // another site (outside review A13, 6 Dec 2026). No control characters or backslashes at all, and the
  // parsed address must stay on this site.
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return "/";
  try {
    const base = "https://turuj.invalid";
    const u = new URL(raw, base);
    if (u.origin !== base) return "/";
    const out = (u.pathname + u.search + u.hash).slice(0, 300);
    // "/.//example.com" parses to the path "//example.com", which a browser reads as another site (review, Dec 2026).
    return out.startsWith("//") ? "/" : out;
  } catch {
    return "/";
  }
}

export interface AccountMonth {
  month: string;
  /** Accounts made this month. */
  created: number;
  /** Sign-ins this month (a new account's first one included), by way. */
  google: number;
  email: number;
  password: number;
}

/** Accounts for /statistiky: the total and each month, newest first; null without the database. */
export async function accountStats(): Promise<{ total: number; months: AccountMonth[] } | null> {
  const d = await accountDb().catch(() => null);
  if (!d) return null;
  const [made, signins] = await Promise.all([
    d.prepare(`SELECT substr(created, 1, 7) AS month, COUNT(*) AS n FROM account GROUP BY month`).all<{ month: string; n: number }>(),
    d.prepare(`SELECT month, method, n FROM signin_month`).all<{ month: string; method: string; n: number }>(),
  ]);
  const months = new Map<string, AccountMonth>();
  const at = (month: string) => {
    let m = months.get(month);
    if (!m) months.set(month, (m = { month, created: 0, google: 0, email: 0, password: 0 }));
    return m;
  };
  let total = 0;
  for (const r of made.results) {
    at(r.month).created += r.n;
    total += r.n;
  }
  for (const r of signins.results) if (r.method === "google" || r.method === "email" || r.method === "password") at(r.month)[r.method] += r.n;
  return { total, months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)) };
}

/** Shortest password we take. */
export const PW_MIN = 8;
/** Wrong passwords in a row before the account waits, and how long. */
export const PW_TRIES = 8;
export const PW_LOCK_MIN = 15;
/**
 * PBKDF2 rounds for new hashes. 100,000 took ~16 ms of CPU in a test, over the free Workers plan's
 * 10 ms a request, so half that. Each hash keeps its own count: raise this on a paid plan and old
 * passwords still check.
 */
const PW_ROUNDS = 50_000;

const b64 = (a: Uint8Array) => btoa(String.fromCharCode(...a));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, rounds: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256));
}

/** "pbkdf2$rounds$salt$hash", all a password check needs. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PW_ROUNDS}$${b64(salt)}$${b64(await pbkdf2(password, salt, PW_ROUNDS))}`;
}

export async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [kind, rounds, salt, hash] = stored.split("$");
  if (kind !== "pbkdf2" || !salt || !hash) return false;
  const got = await pbkdf2(password, unb64(salt), Number(rounds));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

/** A password we take: long enough, not absurdly long. */
export function okPassword(raw: unknown): raw is string {
  return typeof raw === "string" && raw.length >= PW_MIN && raw.length <= 200;
}

export async function setPassword(accountId: string, password: string): Promise<void> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  // A new password signs out every device (outside review A15, 6 Dec 2026): after "Zabudli ste heslo?"
  // nobody who had the old one stays signed in. Callers start the new session afterwards.
  await d.batch([
    d.prepare(`UPDATE account SET pw = ?, pw_fails = 0, pw_locked = 0 WHERE id = ?`).bind(await hashPassword(password), accountId),
    d.prepare(`DELETE FROM account_session WHERE account = ?`).bind(accountId),
  ]);
}

export async function setName(accountId: string, name: string): Promise<void> {
  const d = await accountDb();
  if (!d) return;
  await d.prepare(`UPDATE account SET name = ? WHERE id = ?`).bind(name, accountId).run();
}

export type PasswordLogin = { ok: true; account: Account } | { ok: false; why: "wrong" | "locked" };

/** A hash of nothing, checked when there is no password to check, so every answer takes about as long. */
let dummyHash: Promise<string> | null = null;

/**
 * Checks email + password. Unknown email, an account with no password yet (made with Google or a code)
 * and a wrong password all answer "wrong", after the same hashing work, so the form doesn't tell anyone
 * which emails have accounts (outside review A46, 6 Dec 2026); the message itself points to "Zabudli ste
 * heslo?" and Google. After PW_TRIES wrong ones in a row it waits a while; the count goes up in one
 * statement, so parallel guesses can't all pass (A47).
 */
export async function passwordLogin(email: string, password: string): Promise<PasswordLogin> {
  const d = await accountDb();
  if (!d) throw new Error("no database");
  const row = await d
    .prepare(`SELECT id, email, name, pw, pw_locked FROM account WHERE email = ?`)
    .bind(email)
    .first<Account & { pw: string | null; pw_locked: number }>();
  if (!row || !row.pw) {
    dummyHash ??= hashPassword("turuj-no-password");
    await passwordMatches(password, await dummyHash);
    // An email with no password says "locked" after as many tries as a real account (outside review, Dec 2026:
    // only real accounts were ever locked, so "locked" told that the email had one). Counted for the day.
    const tries = await takeBudget(d, await personScope(d, "pwtry", email), 1, PW_TRIES);
    return { ok: false, why: tries === 1 ? "wrong" : "locked" };
  }
  // The try is counted before the password is checked, in one statement that also checks the lock (outside review,
  // Dec 2026: parallel guesses all read "not locked" first and were all checked). Past PW_TRIES the account waits.
  const now = Date.now();
  const taken = await d
    .prepare(`UPDATE account SET pw_fails = pw_fails + 1 WHERE id = ? AND pw_locked <= ? AND pw_fails < ? RETURNING pw_fails`)
    .bind(row.id, now, PW_TRIES)
    .first<{ pw_fails: number }>();
  if (!taken) {
    // No tries left: start the wait if it isn't running yet.
    await d.prepare(`UPDATE account SET pw_fails = 0, pw_locked = ? WHERE id = ? AND pw_locked <= ?`).bind(now + PW_LOCK_MIN * 60_000, row.id, now).run();
    return { ok: false, why: "locked" };
  }
  if (await passwordMatches(password, row.pw)) {
    await d.prepare(`UPDATE account SET pw_fails = 0 WHERE id = ?`).bind(row.id).run();
    return { ok: true, account: { id: row.id, email: row.email, name: row.name } };
  }
  if (taken.pw_fails < PW_TRIES) return { ok: false, why: "wrong" };
  await d.prepare(`UPDATE account SET pw_fails = 0, pw_locked = ? WHERE id = ?`).bind(now + PW_LOCK_MIN * 60_000, row.id).run();
  return { ok: false, why: "locked" };
}
