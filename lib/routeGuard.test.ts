import { describe, expect, it } from "vitest";
import { declaredTooBig, fromOtherSite, notJson, overRouteLimit } from "./routeGuard";

const req = (headers: Record<string, string> = {}) => new Request("https://example.org/api/drive?from=48.1,17.1&to=49,20", { headers });

describe("route guards", () => {
  it("turns away other sites' pages, lets our pages and plain requests through", () => {
    expect(fromOtherSite(req({ "Sec-Fetch-Site": "cross-site" }))).toBe(true);
    expect(fromOtherSite(req({ "Sec-Fetch-Site": "same-site" }))).toBe(true);
    expect(fromOtherSite(req({ "Sec-Fetch-Site": "same-origin" }))).toBe(false);
    expect(fromOtherSite(req({ "Sec-Fetch-Site": "none" }))).toBe(false);
    expect(fromOtherSite(req())).toBe(false);
  });

  it("without the Cloudflare limiter (local dev) nothing is limited", async () => {
    expect(await overRouteLimit(req())).toBeNull();
  });
});

describe("older browsers and sign-in posts (review A48, A53)", () => {
  const at = (headers: Record<string, string>) => new Request("https://turuj.sk/api/auth/password", { method: "POST", headers });
  it("falls back to Origin without Sec-Fetch-Site", () => {
    expect(fromOtherSite(at({ Origin: "https://evil.example" }))).toBe(true);
    expect(fromOtherSite(at({ Origin: "null" }))).toBe(true);
    expect(fromOtherSite(at({ Origin: "https://turuj.sk" }))).toBe(false);
    expect(fromOtherSite(at({}))).toBe(false);
  });
  it("asks sign-in posts for JSON", () => {
    expect(notJson(at({ "Content-Type": "text/plain" }))).toBe(true);
    expect(notJson(at({}))).toBe(true);
    expect(notJson(at({ "Content-Type": "application/json; charset=utf-8" }))).toBe(false);
  });
  it("refuses a body declared too big before reading it", () => {
    expect(declaredTooBig(at({ "Content-Length": "5000" }), 4000)).toBe(true);
    expect(declaredTooBig(at({ "Content-Length": "100" }), 4000)).toBe(false);
    expect(declaredTooBig(at({}), 4000)).toBe(false);
  });
});
