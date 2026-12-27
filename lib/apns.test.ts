import { describe, expect, it, vi } from "vitest";
import { APNS_TEAM, APNS_TOPIC, apnsPayload, apnsSubOf, providerToken, sendApns } from "@/lib/apns";
import { fromB64url } from "@/lib/webPush";

const m = { title: "Predpoveď sa zhoršila · Sitno", body: "Na výlet zajtra teraz hlásia búrky okolo 14:00.", url: "/ulozene?otvorit=sitno", tag: "turuj-sitno-wx" };
const token = "ab".repeat(32);

async function key() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der)).replace(/.{64}/g, "$&\n")}\n-----END PRIVATE KEY-----\n`;
  return { pem, pub: pair.publicKey };
}

describe("Apple push", () => {
  it("signs the provider token the way Apple checks it (ES256, team, key id)", async () => {
    const { pem, pub } = await key();
    const jwt = await providerToken({ key: pem, keyId: "ABC123DEFG" }, 1_800_000_000_000);
    const [h, c, sig] = jwt.split(".");
    expect(JSON.parse(new TextDecoder().decode(fromB64url(h)))).toEqual({ alg: "ES256", kid: "ABC123DEFG" });
    expect(JSON.parse(new TextDecoder().decode(fromB64url(c)))).toEqual({ iss: APNS_TEAM, iat: 1_800_000_000 });
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, fromB64url(sig), new TextEncoder().encode(`${h}.${c}`));
    expect(ok).toBe(true);
  });

  it("takes only real device tokens", () => {
    expect(apnsSubOf({ apns: token, env: "sandbox" })).toEqual({ apns: token, env: "sandbox" });
    expect(apnsSubOf({ apns: token })).toEqual({ apns: token, env: "production" });
    expect(apnsSubOf({ apns: "zz" })).toBeNull();
    expect(apnsSubOf({ apns: token + "/../x" })).toBeNull();
  });

  it("marks only urgent alerts time sensitive, and carries the page to open", () => {
    expect(JSON.parse(apnsPayload(m, true))).toEqual({
      aps: { alert: { title: m.title, body: m.body }, sound: "default", "thread-id": m.tag, "interruption-level": "time-sensitive" },
      url: m.url,
    });
    expect(JSON.parse(apnsPayload(m, false)).aps["interruption-level"]).toBe("active");
  });

  it("sends to the right server and topic, and forgets a removed app", async () => {
    const { pem } = await key();
    const cfg = { key: pem, keyId: "ABC123DEFG" };
    const doFetch = vi.fn(async () => new Response(null, { status: 200 }));
    expect(await sendApns({ apns: token, env: "production" }, m, true, cfg, null, Date.now(), doFetch as unknown as typeof fetch)).toBe("ok");
    const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://api.push.apple.com/3/device/${token}`);
    expect((init.headers as Record<string, string>)["apns-topic"]).toBe(APNS_TOPIC);
    expect((init.headers as Record<string, string>)["apns-push-type"]).toBe("alert");
    const gone = vi.fn(async () => Response.json({ reason: "Unregistered" }, { status: 410 }));
    expect(await sendApns({ apns: token, env: "sandbox" }, m, false, cfg, null, Date.now(), gone as unknown as typeof fetch)).toBe("gone");
    expect((gone.mock.calls[0] as unknown as [string])[0]).toContain("api.sandbox.push.apple.com");
    const busy = vi.fn(async () => Response.json({ reason: "TooManyRequests" }, { status: 429 }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await sendApns({ apns: token, env: "production" }, m, false, cfg, null, Date.now(), busy as unknown as typeof fetch)).toBe("failed");
  });
});
