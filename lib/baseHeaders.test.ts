import { describe, expect, it } from "vitest";
import { BASE_HEADERS, withBaseHeaders } from "@/lib/baseHeaders";

describe("withBaseHeaders (review A56)", () => {
  it("adds the site-wide headers a Worker-built answer lacks, keeping its own", async () => {
    const res = withBaseHeaders(new Response("{}", { headers: { "Content-Type": "application/json", "X-Frame-Options": "SAMEORIGIN" } }));
    for (const k of Object.keys(BASE_HEADERS)) expect(res.headers.has(k)).toBe(true);
    expect(res.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(await res.text()).toBe("{}");
  });
  it("leaves a complete answer as it is", () => {
    const full = new Response("x", { headers: BASE_HEADERS });
    expect(withBaseHeaders(full)).toBe(full);
  });
});
