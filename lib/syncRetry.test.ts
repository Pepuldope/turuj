import { describe, expect, it } from "vitest";
import { retryWait } from "@/lib/accountSync";

describe("sync retry after a failure (review A19)", () => {
  const at = 1_800_000_000_000;
  it("goes at once when nothing failed", () => {
    expect(retryWait(null, at)).toBe(0);
  });
  it("waits 15 min, doubling up to 6 h", () => {
    expect(retryWait({ account: "a", at, n: 1 }, at)).toBe(15 * 60_000);
    expect(retryWait({ account: "a", at, n: 3 }, at)).toBe(60 * 60_000);
    expect(retryWait({ account: "a", at, n: 40 }, at)).toBe(6 * 3600_000);
    expect(retryWait({ account: "a", at, n: 1 }, at + 20 * 60_000)).toBe(0);
  });
});
