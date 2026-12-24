import { describe, expect, it } from "vitest";
import { SLOVAK_NAME, slovakLabels, slovakTextField } from "@/lib/mapLayers";

describe("Slovak names on the base map", () => {
  it("swaps English and Latin name fields for the Slovak name", () => {
    expect(slovakTextField(["coalesce", ["get", "name_en"], ["get", "name"]])).toEqual(SLOVAK_NAME);
    expect(slovakTextField("{name:latin}\n{name:nonlatin}")).toEqual(SLOVAK_NAME);
    expect(slovakTextField(["get", "name:en"])).toEqual(SLOVAK_NAME);
  });

  it("keeps road numbers, plain local names and our own labels", () => {
    expect(slovakTextField(["get", "ref"])).toBeNull();
    expect(slovakTextField(["get", "name"])).toBeNull();
    expect(slovakTextField(["get", "n"])).toBeNull();
    expect(slovakTextField(undefined)).toBeNull();
  });

  it("changes only the base style's symbol layers once the style is loaded", () => {
    let ready = () => {};
    const set: [string, unknown][] = [];
    const map = {
      on: (_: "style.load", fn: () => void) => void (ready = fn),
      getStyle: () => ({
        layers: [
          { id: "place_country", type: "symbol", layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]] } },
          { id: "road_shield", type: "symbol", layout: { "text-field": ["get", "ref"] } },
          { id: "water", type: "fill" },
        ],
      }),
      setLayoutProperty: (id: string, _: string, v: unknown) => void set.push([id, v]),
    };
    slovakLabels(map);
    expect(set).toEqual([]);
    ready();
    expect(set).toEqual([["place_country", SLOVAK_NAME]]);
  });
});
