import { describe, expect, it } from "vitest";
import { searchName, withSearchName } from "./searchNames";

describe("searchNames", () => {
  it("names Štefánik's tomb Bradlo and keeps the map name", () => {
    const t = withSearchName({ slug: "mohyla-generala-milana-rastislava-stefanika", name: "Mohyla generála Milana Rastislava Štefánika" });
    expect(t.name).toBe("Bradlo");
    expect(t.name_osm).toBe("Mohyla generála Milana Rastislava Štefánika");
  });
  it("gives the small Bradlo its village", () => {
    expect(withSearchName({ slug: "bradlo", name: "Bradlo" }).name).toBe("Bradlo pri Trebichave");
  });
  it("leaves other trips alone", () => {
    const t = { slug: "krivan", name: "Kriváň" };
    expect(withSearchName(t)).toBe(t);
    expect(searchName("_comment")).toBeNull();
  });
});
