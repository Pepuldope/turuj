import type { PlaceGuide } from "./types";

// Draft 5 Dec 2026 from Túruj route data (public/data/trips/oravsky-hrad*.json) and Oravské múzeum's pages.
export const oravskyHrad: PlaceGuide = {
  place: "oravsky-hrad",
  verifiedOn: "2026-12-05",
  by: "P.N.",
  draft: true,
  recheckBy: "2027-03-01",
  route: ["Oravský hrad je skôr návšteva než túra: od auta je to ku vchodu pár minút a hlavná prehliadka so sprievodcom trvá asi hodinu. Kto chce k hradu aj poriadnu túru, vyberie [celodennú cestu z Príslopu](/trasa/oravsky-hrad-prislop)."],
  when: ["Hrad nemá otvorené každý deň. Podľa [Oravského múzea](https://oravskemuzeum.sk/en/exhibition/orava-castle/opening-hours) (stav 5. 12. 2026) je zatvorený 24. až 26. 12. a väčšinu apríla, v zime býva otvorené od 9:00 do 15:00."],
  sources: [
    { label: "Oravské múzeum: Oravský hrad, otváracie hodiny", url: "https://oravskemuzeum.sk/en/exhibition/orava-castle/opening-hours" },
    { label: "cp.sk: cestovné poriadky", url: "https://cp.sk/" },
  ],
};
