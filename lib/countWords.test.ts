import { describe, expect, it } from "vitest";
import { offlineMapsWord, offlineOfAll, savedTripsWord, skForm, spacesWord } from "@/lib/countWords";
import { EN } from "@/lib/en";

const sk = (s: string, v?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k] ?? `{${k}}`));
const en = (s: string, v?: Record<string, string | number>) => sk(EN[s] ?? `MISSING ${s}`, v);

describe("Slovak words after a number (Peter 28 Dec 2026)", () => {
  it("picks one, few and many", () => {
    expect([0, 1, 2, 4, 5, 11, 21].map((n) => skForm(n, "a", "b", "c"))).toEqual(["c", "a", "b", "b", "c", "c", "c"]);
  });
  it("saved trips and offline maps on Nastavenia", () => {
    expect([0, 1, 3, 7].map((n) => savedTripsWord(n, sk))).toEqual(["uložených výletov", "uložený výlet", "uložené výlety", "uložených výletov"]);
    expect([0, 1, 3, 7].map((n) => offlineMapsWord(n, sk))).toEqual(["máp offline", "mapa offline", "mapy offline", "máp offline"]);
    expect(offlineOfAll(0, 1, sk)).toBe("0 z 1 uloženého výletu v tomto zariadení");
    expect(offlineOfAll(2, 3, sk)).toBe("2 z 3 uložených výletov v tomto zariadení");
  });
  it("car park spaces", () => {
    expect([1, 3, 40].map((n) => spacesWord(n, sk))).toEqual(["1 miesto", "3 miesta", "40 miest"]);
  });
  it("every form has English", () => {
    expect([savedTripsWord(1, en), savedTripsWord(3, en), offlineMapsWord(1, en), offlineMapsWord(5, en)]).toEqual(["saved trip", "saved trips", "offline map", "offline maps"]);
    expect([offlineOfAll(0, 1, en), spacesWord(1, en), spacesWord(3, en)]).toEqual(["0 of 1 saved trip on this device", "1 space", "3 spaces"]);
    expect(savedTripsWord(0, en)).toBe("saved trips");
  });
});
