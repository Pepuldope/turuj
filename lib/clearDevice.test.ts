import { afterEach, describe, expect, it, vi } from "vitest";
import { clearThisDevice } from "@/lib/clearDevice";

function fake(entries: Record<string, string>): Storage {
  const m = new Map(Object.entries(entries));
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("clearThisDevice", () => {
  it("removes every Túruj key but keeps the language and other sites' keys", () => {
    const local = fake({ "turuj-saved-trips": "[]", "turuj-start": "{}", "umami.disabled": "1", "turuj-lang": "en", other: "x" });
    const session = fake({ "turuj-trail": "[]" });
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", session);
    expect(clearThisDevice()).toBe(4);
    expect(local.getItem("turuj-lang")).toBe("en");
    expect(local.getItem("other")).toBe("x");
    expect(local.length).toBe(2);
    expect(session.length).toBe(0);
  });
});
