import { describe, expect, it } from "vitest";
import { PRIVACY_SK } from "@/content/legal/sukromie";
import { PRIVACY_EN } from "@/content/legal/sukromie.en";
import { TERMS_SK } from "@/content/legal/podmienky";
import { TERMS_EN } from "@/content/legal/podmienky.en";
import { fillFacts } from "@/lib/legalText";

describe("terms and privacy texts", () => {
  it("fill every {{fact}} (COUNT_ME is the opt-out button)", () => {
    for (const text of [TERMS_SK, TERMS_EN, PRIVACY_SK, PRIVACY_EN]) {
      expect(fillFacts(text).replace("{{COUNT_ME}}", "").match(/\{\{\w+\}\}/g)).toBeNull();
    }
  });

  it("keep no draft markers", () => {
    for (const text of [TERMS_SK, PRIVACY_SK]) expect(text).not.toMatch(/DOPLNIŤ|NÁVRH|Overiť/);
  });
});

// The English privacy and terms pages are translations of the Slovak ones. A change made in one language only shows up here.
describe.each([
  ["privacy", PRIVACY_SK, PRIVACY_EN],
  ["terms", TERMS_SK, TERMS_EN],
])("English %s text follows the Slovak one", (_name, SK, EN) => {
  const blocks = (text: string) => text.split(/\n\s*\n/).map((b) => b.trim());
  const kind = (b: string) => (b.startsWith("### ") ? `heading ${b.match(/^### (\d+)\./)?.[1]}` : b.startsWith("|") ? `table ${b.split("\n").length} rows` : b.includes("\n- ") || b.startsWith("- ") ? `list ${b.split("\n").filter((l) => l.startsWith("- ")).length}` : /^\{\{\w+\}\}$/.test(b) ? "block" : "text");
  const sk = blocks(SK);
  const en = blocks(EN);

  it("has the same blocks in the same order: headings, tables with as many rows, lists with as many points", () => {
    expect(en.map(kind)).toEqual(sk.map(kind));
  });

  it("names the same cookies and storage keys, block by block", () => {
    const codes = (b: string) => [...b.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    expect(en.map(codes)).toEqual(sk.map(codes));
  });

  it("keeps the same numbers (days, minutes, metres, articles) in every block", () => {
    const numbers = (b: string) => (b.match(/\d+/g) ?? []).sort();
    expect(en.map(numbers)).toEqual(sk.map(numbers));
  });

  it("has no Slovak fact left in it", () => {
    expect(EN).not.toMatch(/\{\{(CONTROLLERS|DB_ACCESS|OPERATORS|OPERATORS_SHORT)\}\}/);
  });
});

// Night test 22 Dec 2026: /uzavery/tanap had id="co" three times ("Čo je zatvorené", "Čo zostáva otvorené"…).
describe("LegalText heading anchors", () => {
  it("are unique on the page; the first keeps the plain anchor", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { LegalText } = await import("@/lib/legalText");
    const { TANAP_CLOSURE_SK } = await import("@/content/uzavery-tanap");
    const { TANAP_CLOSURE_EN } = await import("@/content/uzavery-tanap-en");
    for (const text of [TANAP_CLOSURE_SK, TANAP_CLOSURE_EN, PRIVACY_SK, TERMS_SK]) {
      const ids = [...renderToStaticMarkup(createElement(LegalText, { text })).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
    const html = renderToStaticMarkup(createElement(LegalText, { text: "### Čo je zatvorené\n\n### Čo zostáva otvorené\n\n### Výnimky" }));
    expect(html).toContain('id="co"');
    expect(html).toContain('id="co-2"');
    expect(html).toContain('id="vynimky"');
  });
});
