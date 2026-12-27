// Apple push (APNs) for the iPhone app: the forecast-got-worse alert (lib/weatherWatch.ts) reaches the app this way.
// The app's own reminders are planned on the phone (ios/Turuj/Reminders.swift) and never come through here.
// Signed with a token key (.p8) from the Apple developer account Webikon holds for sk.turuj.ios: Cloudflare secrets
// APNS_KEY (the file's text) and APNS_KEY_ID. Without them nothing is sent and the page plants no watch.
// The key (27 Dec 2026, Key ID in APNS_KEY_ID) is limited to topic sk.turuj.ios on Apple's PRODUCTION server: TestFlight
// and App Store builds. Builds run from Xcode have sandbox tokens and get no alerts (/api/push refuses their watch).
// APNs speaks only HTTP/2: a deployed Worker's fetch gets there through Cloudflare's edge; `wrangler dev` can't.
import type { D1Like } from "@/lib/d1";
import type { Message } from "@/lib/pushPlan";
import { b64url } from "@/lib/webPush";

/** Webikon s.r.o.'s team in the Apple developer account (ios/README.md). */
export const APNS_TEAM = "WVS6T7YTLN";
/** The app's bundle id: the topic every push names. */
export const APNS_TOPIC = "sk.turuj.ios";
/** Apple wants a new token at most every 20 minutes and refuses one older than an hour. */
const TOKEN_FOR_MS = 40 * 60_000;

export interface ApnsConfig {
  key: string;
  keyId: string;
}

/** Where an app's alerts go: the device token iPhone gave the app, and which Apple server it belongs to. */
export interface ApnsSub {
  apns: string;
  /** Builds run from Xcode get "sandbox" tokens; TestFlight and the App Store "production". */
  env: "production" | "sandbox";
}

export const isApnsSub = (v: unknown): v is ApnsSub => typeof (v as ApnsSub | null)?.apns === "string";

/** A device token is 32 bytes or more as hex; Apple may make them longer, never shorter. */
export function apnsSubOf(v: unknown): ApnsSub | null {
  const s = v as ApnsSub | null;
  if (!s || typeof s.apns !== "string" || !/^[0-9a-f]{64,200}$/.test(s.apns)) return null;
  return { apns: s.apns, env: s.env === "sandbox" ? "sandbox" : "production" };
}

/** The key the push table is keyed on, like a web push endpoint. */
export const apnsEndpoint = (s: ApnsSub) => `apns:${s.apns}`;

export function apnsConfig(env: { APNS_KEY?: string; APNS_KEY_ID?: string }): ApnsConfig | null {
  return env.APNS_KEY && env.APNS_KEY_ID ? { key: env.APNS_KEY, keyId: env.APNS_KEY_ID } : null;
}

function pkcs8(pem: string): Uint8Array<ArrayBuffer> {
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The provider token: a JWT signed ES256 with the .p8 key. */
export async function providerToken(cfg: ApnsConfig, now = Date.now()): Promise<string> {
  const enc = new TextEncoder();
  const head = b64url(enc.encode(JSON.stringify({ alg: "ES256", kid: cfg.keyId })));
  const claims = b64url(enc.encode(JSON.stringify({ iss: APNS_TEAM, iat: Math.floor(now / 1000) })));
  const key = await crypto.subtle.importKey("pkcs8", pkcs8(cfg.key), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${head}.${claims}`)));
  return `${head}.${claims}.${b64url(sig)}`;
}

let kept: { token: string; at: number; keyId: string } | null = null;

/** The same token for 40 minutes, kept in D1 so every Worker copy uses one (Apple: TooManyProviderTokenUpdates). */
async function tokenFor(cfg: ApnsConfig, db: D1Like | null, now: number): Promise<string> {
  if (kept && kept.keyId === cfg.keyId && now - kept.at < TOKEN_FOR_MS) return kept.token;
  if (db) {
    const row = await db.prepare(`SELECT jwk FROM push_key WHERE id = 2`).first<{ jwk: string }>();
    const got = row ? (JSON.parse(row.jwk) as { token: string; at: number; keyId: string }) : null;
    if (got && got.keyId === cfg.keyId && now - got.at < TOKEN_FOR_MS && got.at <= now) {
      kept = got;
      return got.token;
    }
  }
  const fresh = { token: await providerToken(cfg, now), at: now, keyId: cfg.keyId };
  kept = fresh;
  if (db) await db.prepare(`INSERT OR REPLACE INTO push_key (id, jwk) VALUES (2, ?)`).bind(JSON.stringify(fresh)).run();
  return fresh.token;
}

/** What Apple gets: the alert, "time-sensitive" when it is about today or tomorrow, and the page a tap opens. */
export function apnsPayload(m: Message, urgent: boolean): string {
  return JSON.stringify({
    aps: { alert: { title: m.title, body: m.body }, sound: "default", "thread-id": m.tag, "interruption-level": urgent ? "time-sensitive" : "active" },
    url: m.url,
  });
}

/** Sends one alert. "gone": the app was removed or its token changed, forget it. */
export async function sendApns(
  sub: ApnsSub,
  m: Message,
  urgent: boolean,
  cfg: ApnsConfig,
  db: D1Like | null,
  now = Date.now(),
  doFetch: typeof fetch = fetch
): Promise<"ok" | "gone" | "failed"> {
  try {
    const host = sub.env === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
    const res = await doFetch(`https://${host}/3/device/${sub.apns}`, {
      method: "POST",
      headers: {
        authorization: `bearer ${await tokenFor(cfg, db, now)}`,
        "apns-topic": APNS_TOPIC,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-collapse-id": m.tag.slice(0, 64),
        "apns-expiration": String(Math.floor(now / 1000) + 6 * 3600),
        "content-type": "application/json",
      },
      body: apnsPayload(m, urgent),
      redirect: "manual",
    });
    if (res.ok) return "ok";
    const reason = ((await res.json().catch(() => ({}))) as { reason?: string }).reason ?? "";
    if (res.status === 410 || reason === "BadDeviceToken" || reason === "Unregistered" || reason === "DeviceTokenNotForTopic") return "gone";
    // A token Apple refused: make a new one next time.
    if (res.status === 403) {
      kept = null;
      if (db) await db.prepare(`DELETE FROM push_key WHERE id = 2`).run();
    }
    console.warn(`[apns] ${res.status} ${reason}`);
    return "failed";
  } catch {
    return "failed";
  }
}
