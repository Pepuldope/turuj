"use client";

import { useEffect, useSyncExternalStore } from "react";
import { setOptedOut } from "@/lib/analytics";
import { askApple, askGoogle, canSignIn, nativeApp, newNonce } from "@/lib/nativeApp";

// Who is signed in, for the browser (app/api/auth/me). Asked once per page load and shared by
// every component; signing in or out updates them all.

export interface MyAccount {
  email: string;
  name: string | null;
  /** A team account: no browser of it is counted (set on /statistiky). */
  team?: boolean;
  /** May see the numbers on /statistiky. */
  stats?: boolean;
}

type State = { loaded: boolean; account: MyAccount | null };

let state: State = { loaded: false, account: null };
let asked: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const l of listeners) l();
}

function ask() {
  asked ??= fetch("/api/auth/me", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : { account: null }))
    .then((j: { account: MyAccount | null }) => {
      // A team account switches counting off in whatever browser it signs in on, as "?nepocitat=1" does.
      if (j.account?.team) setOptedOut(true);
      set({ loaded: true, account: j.account ?? null });
    })
    .catch(() => set({ loaded: true, account: null }));
  return asked;
}

const SERVER: State = { loaded: false, account: null };

function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function useAccount(): State {
  const s = useSyncExternalStore(subscribe, () => state, () => SERVER);
  useEffect(() => void ask(), []);
  return s;
}

export function signedIn(account: MyAccount) {
  if (account.team) setOptedOut(true);
  set({ loaded: true, account });
}

/** Resolves once we know who is signed in (the shared /api/auth/me answer), so a team browser is opted out before anything counts. */
export function whenAccountKnown(): Promise<void> {
  return ask();
}

/** Marks or unmarks the signed-in account as a team one, and the same on this browser; false when the server couldn't. */
export async function setTeamAccount(team: boolean): Promise<boolean> {
  const r = await fetch("/api/auth/team", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ team }),
  }).catch(() => null);
  if (!r?.ok) return false;
  setOptedOut(team);
  if (state.account) set({ loaded: true, account: { ...state.account, team } });
  return true;
}

export async function signOut() {
  await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
  set({ loaded: true, account: null });
}

export type Deleted = "ok" | "apple-manual" | false;

async function postDelete(body: object): Promise<{ ok?: boolean; error?: string; apple?: string } | null> {
  const r = await fetch("/api/auth/delete", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  return r?.ok ? r.json().catch(() => null) : null;
}

/**
 * Deletes the signed-in account for good; false when the server couldn't. In an app that signs in with Apple, an account
 * linked to Apple asks Apple's sheet once more, so the server can tell Apple too. "apple-manual": deleted, but Apple was
 * not told (the sheet was closed, or deleted on the web): the person removes Túruj under their Apple ID by hand.
 */
export async function deleteMyAccount(): Promise<Deleted> {
  let j = await postDelete(canSignIn(nativeApp()) ? { askApple: true } : {});
  if (j?.error === "apple-code") {
    const apple = await askApple(newNonce()).catch(() => null);
    j = await postDelete(apple?.authorizationCode ? { appleCode: apple.authorizationCode } : {});
  }
  if (!j?.ok) return false;
  set({ loaded: true, account: null });
  return j.apple === "manual" ? "apple-manual" : "ok";
}

export type AppSignIn = { ok: true } | { ok: false; error: string } | null;

/** "Pokračovať s Apple" in the iPhone app. null when the person closed Apple's sheet. */
export async function signInWithApple(): Promise<AppSignIn> {
  const nonce = newNonce();
  const apple = await askApple(nonce).catch(() => undefined);
  if (apple === null) return null;
  if (!apple) return { ok: false, error: "apple" };
  return finish("/api/auth/apple", { identityToken: apple.identityToken, nonce, name: apple.name });
}

/** "Pokračovať cez Google" in the iPhone app: our Google flow in Apple's sheet, then the ticket for this web view's session. */
export async function signInWithGoogleInApp(lang: string): Promise<AppSignIn> {
  const got = await askGoogle(lang).catch(() => ({ error: "app" }));
  if (got === null) return null;
  if ("error" in got) return { ok: false, error: got.error === "zrusene" ? "cancelled" : "google" };
  return finish("/api/auth/ticket", got);
}

async function finish(url: string, body: object): Promise<AppSignIn> {
  const r = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const j = ((await r?.json().catch(() => null)) ?? {}) as { account?: MyAccount; error?: string };
  if (r?.ok && j.account) {
    signedIn(j.account);
    return { ok: true };
  }
  return { ok: false, error: j.error ?? "off" };
}

/** Where "Pokračovať cez Google" goes: back to this page afterwards. */
export function googleHref(): string {
  const here = `${location.pathname}${location.search.replace(/[?&]prihlasenie=[^&]*/, "")}`;
  return `/api/auth/google?next=${encodeURIComponent(here || "/")}`;
}

const OPEN_SIGN_IN = "turuj-open-account";

/** Opens the account panel of the top bar (the sign-in form when nobody is signed in). */
export function openSignIn() {
  window.dispatchEvent(new Event(OPEN_SIGN_IN));
}

/** For the top bar: runs `fn` whenever some other component asks for the account panel. */
export function onOpenSignIn(fn: () => void) {
  window.addEventListener(OPEN_SIGN_IN, fn);
  return () => window.removeEventListener(OPEN_SIGN_IN, fn);
}
