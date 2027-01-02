import { describe, expect, it } from "vitest";
import { matchTown, matchTrip, readDay, readSmartLink, smartLinkTarget, type LinkTrip } from "@/lib/smartLink";
import { readLinkDay } from "@/lib/links";
import { getTowns } from "@/lib/trips";

const TRIPS: LinkTrip[] = [
  { slug: "krivan", name: "Kriváň", rank: 100 },
  { slug: "velky-rozsutec", name: "Veľký Rozsutec", rank: 95 },
  { slug: "maly-rozsutec", name: "Malý Rozsutec", rank: 80 },
  { slug: "mohyla-generala-milana-rastislava-stefanika", name: "Mohyla generála Milana Rastislava Štefánika", rank: 79, alt: ["Bradlo"] },
  { slug: "bradlo", name: "Bradlo", rank: 15, alt: ["Bradlo pri Trebichave"] },
  { slug: "strecno", name: "Hrad Strečno", rank: 98, alt: ["Strečno"] },
  { slug: "devin", name: "Devín", rank: 97 },
  { slug: "lomnicky-vrch", name: "Lomnický vrch", rank: 20 },
  { slug: "morske-oko", name: "Morské oko", rank: 90 },
];
const TOWNS = getTowns();
// Friday 1 Jan 2027
const TODAY = "2027-01-01";

describe("smart link", () => {
  it("reads Slovak, English and guessed keys", () => {
    expect(readSmartLink("?do=Rozsutec&z=%C5%BDilina&den=sobota&deti=1")).toEqual({ to: "Rozsutec", from: "Žilina", day: "sobota", kids: true });
    expect(readSmartLink("?to=Krivan&from=Poprad&date=tomorrow&kids=yes")).toEqual({ to: "Krivan", from: "Poprad", day: "tomorrow", kids: true });
    expect(readSmartLink("?kam=Krivan")).toEqual({ to: "Krivan", from: null, day: null, kids: false });
  });

  it("finds the place without accents, with filler words and small typos", () => {
    expect(matchTrip(TRIPS, "Veľký Rozsutec")?.slug).toBe("velky-rozsutec");
    expect(matchTrip(TRIPS, "velky rozsutec")?.slug).toBe("velky-rozsutec");
    expect(matchTrip(TRIPS, "túra na Kriváň")?.slug).toBe("krivan");
    expect(matchTrip(TRIPS, "krivan")?.slug).toBe("krivan");
    expect(matchTrip(TRIPS, "Rozsutec")?.slug).toBe("velky-rozsutec"); // better known of the two
    expect(matchTrip(TRIPS, "Rozsutc")?.slug).toBe("velky-rozsutec");
    expect(matchTrip(TRIPS, "Strečno")?.slug).toBe("strecno");
    expect(matchTrip(TRIPS, "Eiffelova veža")).toBeNull();
    // A word too many: a kind word or one no place has is left out, but never for a place of another kind.
    expect(matchTrip(TRIPS, "Devínsky hrad")?.slug).toBe("devin");
    expect(matchTrip(TRIPS, "Vihorlat Morské oko")?.slug).toBe("morske-oko");
    expect(matchTrip(TRIPS, "Lomnický štít")).toBeNull();
  });

  it("sends the famous Bradlo to Štefánik's tomb, not the small hill", () => {
    expect(matchTrip(TRIPS, "Bradlo")?.slug).toBe("mohyla-generala-milana-rastislava-stefanika");
  });

  it("finds the start town by name, id or its 'z' form", () => {
    expect(matchTown(TOWNS, "Žilina")?.id).toBe("zilina");
    expect(matchTown(TOWNS, "zilina")?.id).toBe("zilina");
    expect(matchTown(TOWNS, "zo Žiliny")?.id).toBe("zilina");
    expect(matchTown(TOWNS, "z Bratislavy")?.id).toBe("bratislava");
    expect(matchTown(TOWNS, "Banská Bystrica")?.id).toBe("banska-bystrica");
    expect(matchTown(TOWNS, "banska-bystrica")?.id).toBe("banska-bystrica");
    expect(matchTown(TOWNS, "Košíc")?.id).toBe("kosice");
    expect(matchTown(TOWNS, "Vienna")).toBeNull();
  });

  it("reads the day from today, never a gone one or one too far ahead", () => {
    expect(readDay("dnes", TODAY)).toBe("2027-01-01");
    expect(readDay("zajtra", TODAY)).toBe("2027-01-02");
    expect(readDay("sobota", TODAY)).toBe("2027-01-02");
    expect(readDay("v nedeľu", TODAY)).toBe("2027-01-03");
    expect(readDay("piatok", TODAY)).toBe("2027-01-01");
    expect(readDay("monday", TODAY)).toBe("2027-01-04");
    expect(readDay("2027-01-10", TODAY)).toBe("2027-01-10");
    expect(readDay("10. 1.", TODAY)).toBe("2027-01-10");
    expect(readDay("10.1.2027", TODAY)).toBe("2027-01-10");
    expect(readDay("2026-12-31", TODAY)).toBeNull();
    expect(readDay("2027-03-01", TODAY)).toBeNull();
    expect(readDay("2027-02-30", TODAY)).toBeNull();
    expect(readDay("hocikedy", TODAY)).toBeNull();
  });

  it("lands on the trip page with the start, day and kids, or on the town's list", () => {
    const ask = readSmartLink("?do=Rozsutec&z=zo%20%C5%BDiliny&den=sobota&deti=1");
    expect(smartLinkTarget(ask, TRIPS, TOWNS, TODAY)).toBe("/trasa/velky-rozsutec?z=zilina&den=2027-01-02&deti=1");
    expect(smartLinkTarget(readSmartLink("?to=krivan"), TRIPS, TOWNS, TODAY, "en")).toBe("/en/trasa/krivan");
    expect(smartLinkTarget(readSmartLink("?z=Poprad"), TRIPS, TOWNS, TODAY)).toBe("/vylety-z/poprad");
    expect(smartLinkTarget(readSmartLink("?do=Nowhere&z=Poprad"), TRIPS, TOWNS, TODAY)).toBe("/vylety-z/poprad");
    expect(smartLinkTarget(readSmartLink("?do=Nowhere"), TRIPS, TOWNS, TODAY)).toBe("/");
    expect(smartLinkTarget(readSmartLink(""), TRIPS, TOWNS, TODAY, "en")).toBe("/en");
  });

  it("gives the trip page the day and kids pace without a meeting time", () => {
    expect(readLinkDay("?z=zilina&den=2027-01-02&deti=1")).toEqual({ date: "2027-01-02", withKids: true });
    expect(readLinkDay("?deti=1")).toEqual({ date: null, withKids: true });
    expect(readLinkDay("?z=zilina")).toBeNull();
    expect(readLinkDay("?den=2027-02-30")).toBeNull();
  });
});
