// "Visit days": how many different days in a month one visitor came back.
// Same method Umami uses for its visitors: a one-way hash of IP + browser
// with a key that changes every month. Nothing is stored on the device and the
// raw IP is never stored; next month the same person gets a new, unrelated hash.

import { isbot as isbotList } from "isbot";

const TIME_ZONE = "Europe/Bratislava";

/** YYYY-MM-DD in Slovak local time. */
export function localDay(now: Date): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

const BOT_UA = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|monitor/i;

/**
 * A crawler, link preview or script by its browser name. `isbot` is the list Umami uses, so the two
 * counts skip the same names; ours stays on top of it.
 */
export function isBot(userAgent: string): boolean {
  return userAgent === "" || BOT_UA.test(userAgent) || isbotList(userAgent);
}

/** The Túruj iPhone app: its web view adds "TurujApp/<version>" to the browser name (ios/Turuj/WebViewController.swift). */
export function fromIosApp(userAgent: string): boolean {
  return /\bTurujApp\//.test(userAgent);
}

/**
 * Networks of cloud servers, not homes or phones: crawlers that run pages in a full browser come from
 * these (14 Dec 2026: ~5,100 one-day "visitors" in a day). Left out on purpose: Cloudflare, Akamai
 * (20940, 36183) and Fastly, which carry Apple's iCloud Private Relay, and VPN hosts such as M247.
 */
const DATA_CENTRE_ASNS: ReadonlySet<number> = new Set([
  15169, // Google
  396982, // Google Cloud
  16509, 14618, // Amazon AWS
  8075, // Microsoft Azure
  45102, // Alibaba Cloud
  132203, // Tencent Cloud
  136907, // Huawei Cloud
  16276, // OVH
  24940, // Hetzner
  14061, // DigitalOcean
  31898, // Oracle Cloud
  63949, // Linode / Akamai Cloud
  51167, // Contabo
  12876, // Scaleway
  20473, // Vultr
]);

export function fromDataCentre(asn: unknown): boolean {
  return typeof asn === "number" && DATA_CENTRE_ASNS.has(asn);
}

/** The visitor's IP as Cloudflare / Vercel / a proxy pass it on, or null. */
export function clientIp(headers: Headers): string | null {
  const direct = headers.get("cf-connecting-ip") ?? headers.get("x-real-ip");
  if (direct) return direct.trim();
  const forwarded = headers.get("x-forwarded-for");
  return forwarded ? forwarded.split(",")[0].trim() : null;
}

/** sha256(salt | month | ip | user agent), hex. */
export async function visitorHash(salt: string, day: string, ip: string, userAgent: string): Promise<string> {
  const month = day.slice(0, 7);
  const bytes = new TextEncoder().encode(`${salt}|${month}|${ip}|${userAgent}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The caller's network number (ASN) as Cloudflare saw it, or null off Cloudflare. */
export async function requestAsn(): Promise<number | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { cf } = await getCloudflareContext({ async: true });
    const asn = (cf as { asn?: unknown } | undefined)?.asn;
    return typeof asn === "number" ? asn : null;
  } catch {
    return null;
  }
}
