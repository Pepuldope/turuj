// Sign in with Apple, iPhone app only (plan: https://claude.ai/artifact/8aLmuhULAviL4RsN9Hn3g8, CHANGELIST C301).
// The app shows Apple's own sheet and hands us the identity token Apple signed; here it is checked against Apple's
// public keys. Nothing is kept from Apple but the person's id ("sub") and the email it gives (often a private
// relay address). Deleting an account also tells Apple (App Review 5.1.1(v), TN3194): that needs a client secret
// signed with the Sign in with Apple key of the team that owns the app (Webikon's, WVS6T7YTLN), stored as the
// Cloudflare secrets APPLE_SIWA_KEY (.p8 file text), APPLE_SIWA_KEY_ID and APPLE_TEAM_ID.

/** The App Store app's bundle id: Apple puts it in the token's "aud". */
export const APPLE_AUDIENCE = "sk.turuj.ios";
export const APPLE_ISSUER = "https://appleid.apple.com";
const KEYS_URL = "https://appleid.apple.com/auth/keys";
/** Apple's keys change rarely; one fetch per Worker instance per hour is plenty. */
const KEYS_TTL_MS = 3600_000;

export interface AppleIdentity {
  sub: string;
  /** Lower-cased; null when Apple sent none (it always does for scope email, but be safe). */
  email: string | null;
  /** True for @privaterelay.appleid.com addresses ("Hide My Email"). */
  privateEmail: boolean;
}

export type AppleCheck = { ok: true; identity: AppleIdentity } | { ok: false; why: "format" | "key" | "signature" | "iss" | "aud" | "expired" | "nonce" | "sub" };

interface Jwk {
  kid: string;
  kty: string;
  alg?: string;
  n: string;
  e: string;
}

let keyCache: { at: number; keys: Jwk[] } | null = null;

/** For tests: forget the cached keys. */
export function resetAppleKeys() {
  keyCache = null;
}

async function appleKeys(fetcher: typeof fetch, force = false): Promise<Jwk[]> {
  if (!force && keyCache && Date.now() - keyCache.at < KEYS_TTL_MS) return keyCache.keys;
  const res = await fetcher(KEYS_URL, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`apple keys ${res.status}`);
  const { keys } = (await res.json()) as { keys?: Jwk[] };
  keyCache = { at: Date.now(), keys: Array.isArray(keys) ? keys : [] };
  return keyCache.keys;
}

export const b64url = {
  decode(s: string): Uint8Array<ArrayBuffer> {
    const b = s.replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(b + "=".repeat((4 - (b.length % 4)) % 4)), (c) => c.charCodeAt(0));
  },
  encode(a: Uint8Array | string): string {
    const bytes = typeof a === "string" ? new TextEncoder().encode(a) : a;
    let s = "";
    for (const x of bytes) s += String.fromCharCode(x);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
};

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Checks an identity token from the app's Sign in with Apple sheet. `nonce` is the raw value the app made; the app
 * gave Apple its SHA-256 (hex), which Apple puts in the token, so a token taken from somewhere else doesn't pass.
 */
export async function checkAppleToken(token: string, nonce: string, opts: { fetcher?: typeof fetch; now?: number } = {}): Promise<AppleCheck> {
  const fetcher = opts.fetcher ?? fetch;
  const parts = token.split(".");
  if (parts.length !== 3 || token.length > 4000) return { ok: false, why: "format" };
  let header: { kid?: string; alg?: string };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(b64url.decode(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64url.decode(parts[1])));
  } catch {
    return { ok: false, why: "format" };
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") return { ok: false, why: "format" };
  let jwk = (await appleKeys(fetcher)).find((k) => k.kid === header.kid);
  // A key Apple added since the last fetch.
  if (!jwk) jwk = (await appleKeys(fetcher, true)).find((k) => k.kid === header.kid);
  if (!jwk || jwk.kty !== "RSA") return { ok: false, why: "key" };
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url.decode(parts[2]), signed))) return { ok: false, why: "signature" };
  if (claims.iss !== APPLE_ISSUER) return { ok: false, why: "iss" };
  const aud = claims.aud;
  if (aud !== APPLE_AUDIENCE && !(Array.isArray(aud) && aud.includes(APPLE_AUDIENCE))) return { ok: false, why: "aud" };
  const nowS = Math.floor((opts.now ?? Date.now()) / 1000);
  if (typeof claims.exp !== "number" || claims.exp < nowS - 60) return { ok: false, why: "expired" };
  if (!nonce || claims.nonce !== (await sha256Hex(nonce))) return { ok: false, why: "nonce" };
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 200) return { ok: false, why: "sub" };
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : null;
  const isPrivate = claims.is_private_email === true || claims.is_private_email === "true" || !!email?.endsWith("@privaterelay.appleid.com");
  return { ok: true, identity: { sub: claims.sub, email: email || null, privateEmail: isPrivate } };
}

export interface AppleSecrets {
  key: string;
  keyId: string;
  teamId: string;
}

/** The Sign in with Apple key from the Cloudflare secrets, or null while Webikon hasn't made one. */
export function appleSecrets(env: Record<string, string | undefined> = process.env): AppleSecrets | null {
  const key = env.APPLE_SIWA_KEY?.trim();
  const keyId = env.APPLE_SIWA_KEY_ID?.trim();
  const teamId = env.APPLE_TEAM_ID?.trim();
  return key && keyId && teamId ? { key, keyId, teamId } : null;
}

/** The short-lived client secret Apple wants for /auth/token and /auth/revoke: a JWT signed with the team's .p8 key (ES256). */
export async function appleClientSecret(s: AppleSecrets, nowMs = Date.now()): Promise<string> {
  const pem = s.key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const iat = Math.floor(nowMs / 1000);
  const head = b64url.encode(JSON.stringify({ alg: "ES256", kid: s.keyId }));
  const body = b64url.encode(JSON.stringify({ iss: s.teamId, iat, exp: iat + 300, aud: APPLE_ISSUER, sub: APPLE_AUDIENCE }));
  // WebCrypto's ECDSA signature is already r||s, the form JWTs use.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url.encode(sig)}`;
}

/**
 * Tells Apple that Túruj no longer uses this person's Sign in with Apple (account deleted). The app asks Apple once more
 * just before, for a fresh authorization code; it is swapped for a token here, which is then revoked. Two subrequests.
 * False when it could not be done: the account is deleted anyway and the page tells the person to remove Túruj under
 * Settings > Apple ID > Sign in with Apple (TN3194).
 */
export async function revokeApple(code: string, s: AppleSecrets | null, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!s || !code) return false;
  try {
    const secret = await appleClientSecret(s);
    const form = (o: Record<string, string>) => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o) });
    const tok = await fetcher(`${APPLE_ISSUER}/auth/token`, form({ client_id: APPLE_AUDIENCE, client_secret: secret, code, grant_type: "authorization_code" }));
    if (!tok.ok) return false;
    const { refresh_token, access_token } = (await tok.json()) as { refresh_token?: string; access_token?: string };
    const token = refresh_token ?? access_token;
    if (!token) return false;
    const rev = await fetcher(
      `${APPLE_ISSUER}/auth/revoke`,
      form({ client_id: APPLE_AUDIENCE, client_secret: secret, token, token_type_hint: refresh_token ? "refresh_token" : "access_token" }),
    );
    return rev.ok;
  } catch (err) {
    console.warn("[auth] apple revoke failed:", err);
    return false;
  }
}
