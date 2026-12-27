// Sign in with Apple and the app's one-time sign-in tickets (lib/appleSignIn.ts, lib/auth.ts), against an in-memory
// SQLite in D1's shape as in lib/auth.test.ts, and tokens signed here with a key that stands in for Apple's.
import { createRequire } from "node:module";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { D1Like, D1Statement } from "@/lib/d1";

interface DatabaseSync {
  prepare(sql: string): { run(...v: unknown[]): unknown; get(...v: unknown[]): unknown; all(...v: unknown[]): unknown[] };
}
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };

let db: D1Like | null = null;
vi.mock("@/lib/d1", () => ({ getDb: async () => db }));
const auth = await import("@/lib/auth");
const apple = await import("@/lib/appleSignIn");

function d1(sqlite: DatabaseSync): D1Like {
  const statement = (sql: string, values: unknown[] = []): D1Statement => ({
    bind: (...v) => statement(sql, v),
    run: async () => sqlite.prepare(sql).run(...values),
    first: async <T,>() => (sqlite.prepare(sql).get(...values) as T | undefined) ?? null,
    all: async <T,>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
  });
  return { prepare: (sql) => statement(sql), batch: async (s) => { for (const x of s) await x.run(); } };
}
const sqlite = new DatabaseSync(":memory:");
db = d1(sqlite);

const { b64url } = apple;
const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

let keys: CryptoKeyPair;
let jwks: { keys: object[] };
let keyFetches = 0;
const fetcher = (async () => {
  keyFetches++;
  return new Response(JSON.stringify(jwks));
}) as unknown as typeof fetch;

beforeAll(async () => {
  keys = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pub = (await crypto.subtle.exportKey("jwk", keys.publicKey)) as JsonWebKey;
  jwks = { keys: [{ kty: "RSA", kid: "K1", alg: "RS256", use: "sig", n: pub.n, e: pub.e }] };
});

async function token(claims: Record<string, unknown>, kid = "K1", key = keys.privateKey): Promise<string> {
  const head = b64url.encode(JSON.stringify({ alg: "RS256", kid }));
  const body = b64url.encode(JSON.stringify(claims));
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url.encode(sig)}`;
}

const NONCE = "a-random-nonce-from-the-page-123";
const good = async (extra: Record<string, unknown> = {}) => ({
  iss: "https://appleid.apple.com",
  aud: "sk.turuj.ios",
  exp: Math.floor(Date.now() / 1000) + 600,
  iat: Math.floor(Date.now() / 1000),
  sub: "001234.abcdef.0001",
  email: "Peter@Example.sk",
  email_verified: true,
  nonce: await hex(NONCE),
  ...extra,
});

describe("Apple identity token", () => {
  it("takes a token Apple signed for our app", async () => {
    apple.resetAppleKeys();
    const got = await apple.checkAppleToken(await token(await good()), NONCE, { fetcher });
    expect(got).toEqual({ ok: true, identity: { sub: "001234.abcdef.0001", email: "peter@example.sk", privateEmail: false } });
  });

  it("refuses wrong app, issuer, nonce, an old token and a bad signature", async () => {
    const check = async (claims: Record<string, unknown>, nonce = NONCE) => apple.checkAppleToken(await token(await good(claims)), nonce, { fetcher });
    expect(await check({ aud: "sk.turuj.app" })).toEqual({ ok: false, why: "aud" });
    expect(await check({ iss: "https://evil.example" })).toEqual({ ok: false, why: "iss" });
    expect(await check({}, "another-nonce-not-the-one-used")).toEqual({ ok: false, why: "nonce" });
    expect(await check({ exp: Math.floor(Date.now() / 1000) - 3600 })).toEqual({ ok: false, why: "expired" });
    const other = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    expect(await apple.checkAppleToken(await token(await good(), "K1", other.privateKey), NONCE, { fetcher })).toEqual({ ok: false, why: "signature" });
    expect(await apple.checkAppleToken("not.a.token", NONCE, { fetcher })).toEqual({ ok: false, why: "format" });
  });

  it("fetches the keys again for a key it hasn't seen, then keeps them", async () => {
    apple.resetAppleKeys();
    keyFetches = 0;
    expect((await apple.checkAppleToken(await token(await good(), "NEW"), NONCE, { fetcher })).ok).toBe(false);
    expect(keyFetches).toBe(2);
    await apple.checkAppleToken(await token(await good()), NONCE, { fetcher });
    expect(keyFetches).toBe(2);
  });

  it("knows Hide My Email addresses", async () => {
    const got = await apple.checkAppleToken(await token(await good({ email: "x7k2@privaterelay.appleid.com", is_private_email: "true" })), NONCE, { fetcher });
    expect(got.ok && got.identity.privateEmail).toBe(true);
  });
});

describe("Apple accounts", () => {
  it("joins an account with the same email, then finds it by the Apple id even when the email changes", async () => {
    const existing = await auth.accountFor("jana@example.sk");
    const a = await auth.accountForApple({ sub: "S1", email: "jana@example.sk", privateEmail: false, name: "Jana" });
    expect(a).toMatchObject({ ok: true, isNew: false, account: { id: existing.id, name: "Jana" } });
    const b = await auth.accountForApple({ sub: "S1", email: "other@privaterelay.appleid.com", privateEmail: true, name: null });
    expect(b.ok && b.account.id).toBe(existing.id);
    expect(await auth.hasAppleLogin(existing.id)).toBe(true);
    expect(sqlite.prepare(`SELECT team FROM account_login WHERE sub = 'S1'`).get()).toEqual({ team: auth.APPLE_TEAM });
  });

  it("makes a new account for a relay address, and needs an email", async () => {
    const a = await auth.accountForApple({ sub: "S2", email: "abc@privaterelay.appleid.com", privateEmail: true, name: "Fero" });
    expect(a).toMatchObject({ ok: true, isNew: true, account: { email: "abc@privaterelay.appleid.com", name: "Fero" } });
    expect(await auth.accountForApple({ sub: "S3", email: null, privateEmail: false, name: null })).toEqual({ ok: false, why: "email" });
  });

  it("deleting the account drops its Apple link", async () => {
    const a = await auth.accountForApple({ sub: "S4", email: "gone@example.sk", privateEmail: false, name: null });
    if (!a.ok) throw new Error("no account");
    await auth.deleteAccount(a.account);
    expect(await auth.hasAppleLogin(a.account.id)).toBe(false);
    const again = await auth.accountForApple({ sub: "S4", email: "gone@example.sk", privateEmail: false, name: null });
    expect(again.ok && again.isNew).toBe(true);
  });
});

describe("app sign-in tickets (Google in the iPhone app)", () => {
  const verifier = "v".repeat(20) + "erifier-0123456789-abcdefghijklmnop";

  it("works once, and only with the verifier", async () => {
    const acc = await auth.accountFor("tik@example.sk");
    const challenge = await auth.challengeOf(verifier);
    const t1 = await auth.newAppTicket(acc.id, challenge, "google");
    expect(await auth.redeemAppTicket(t1, verifier)).toMatchObject({ account: { id: acc.id }, method: "google" });
    expect(await auth.redeemAppTicket(t1, verifier)).toBeNull();
    // A wrong verifier spends the ticket too: a caught ticket can't be tried again.
    const t2 = await auth.newAppTicket(acc.id, challenge, "google");
    expect(await auth.redeemAppTicket(t2, "w".repeat(43))).toBeNull();
    expect(await auth.redeemAppTicket(t2, verifier)).toBeNull();
  });

  it("runs out after two minutes", async () => {
    const acc = await auth.accountFor("late@example.sk");
    const t = await auth.newAppTicket(acc.id, await auth.challengeOf(verifier), "google");
    vi.useFakeTimers({ now: Date.now() + (auth.APP_TICKET_S + 1) * 1000, toFake: ["Date"] });
    try {
      expect(await auth.redeemAppTicket(t, verifier)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("makes the PKCE S256 challenge (RFC 7636 example)", async () => {
    expect(await auth.challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    expect(auth.okChallenge("short")).toBe(false);
    expect(auth.okChallenge("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")).toBe(true);
  });
});

describe("Apple client secret and revoke", () => {
  it("signs an ES256 client secret Apple can check with the key's public half", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const der = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der)).replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
    const jwt = await apple.appleClientSecret({ key: pem, keyId: "ABC123DEFG", teamId: "WVS6T7YTLN" }, 1_800_000_000_000);
    const [h, b, s] = jwt.split(".");
    expect(JSON.parse(new TextDecoder().decode(b64url.decode(h)))).toEqual({ alg: "ES256", kid: "ABC123DEFG" });
    expect(JSON.parse(new TextDecoder().decode(b64url.decode(b)))).toEqual({ iss: "WVS6T7YTLN", iat: 1_800_000_000, exp: 1_800_000_300, aud: "https://appleid.apple.com", sub: "sk.turuj.ios" });
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, b64url.decode(s), new TextEncoder().encode(`${h}.${b}`))).toBe(true);

    const calls: string[] = [];
    const appleServer = (async (url: string, init: RequestInit) => {
      calls.push(`${url} ${new URLSearchParams(String(init.body)).get("grant_type") ?? new URLSearchParams(String(init.body)).get("token_type_hint")}`);
      return url.endsWith("/auth/token") ? new Response(JSON.stringify({ refresh_token: "r1", access_token: "a1" })) : new Response("");
    }) as unknown as typeof fetch;
    expect(await apple.revokeApple("code1", { key: pem, keyId: "ABC123DEFG", teamId: "WVS6T7YTLN" }, appleServer)).toBe(true);
    expect(calls).toEqual(["https://appleid.apple.com/auth/token authorization_code", "https://appleid.apple.com/auth/revoke refresh_token"]);
  });

  it("says no without a key or a code", async () => {
    expect(await apple.revokeApple("code", null)).toBe(false);
    expect(apple.appleSecrets({ APPLE_SIWA_KEY: "x", APPLE_SIWA_KEY_ID: "" })).toBeNull();
  });
});
