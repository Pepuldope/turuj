import type { PlaceGuide } from "./types";

// Draft 5 Dec 2026 from Túruj route data (public/data/trips/velky-rozsutec*.json), data/closure-rules.json
// (malafatra-jarna-uzavera, verified 23 Nov 2026) and NP Malá Fatra's page.
export const velkyRozsutec: PlaceGuide = {
  place: "velky-rozsutec",
  verifiedOn: "2026-12-05",
  by: "P.N.",
  draft: true,
  recheckBy: "2027-02-20",
  route: [
    "Veľký Rozsutec (1 610 m) je celodenná túra. Hlavná cesta zo **Štefanovej** má 12,1 km tam a späť a 1 007 m stúpania, počítajte so 7 hodinami. Zo severu [z Petrovej (Jánošíkov dvor)](/trasa/velky-rozsutec-petrova-janosikov-dvor) je to 11,2 km a 1 093 m, asi 7 h 15 min. Z Bieleho potoka sú cesty dlhé 12,6 až 13,9 km.",
    "Stúpanie je vyše 1 000 m. Pre malé deti a úplných začiatočníkov to nie je, tí si vyberú ľahší cieľ v okolí Vrátnej.",
  ],
  parking: [
    "Štefanová má platené parkovisko asi 200 m od chodníka a zastávku autobusu Terchová, Vrátna, Štefanová. Spoje autobusom sú na [cp.sk](https://cp.sk/).",
  ],
  when: [
    "Pozor na jarnú uzáveru: chodník na vrchol sa každý rok zatvára od 1. marca do 15. júna, nasledujúca uzávera platí od 1. 3. 2027 do 15. 6. 2027 podľa [NP Malá Fatra](https://www.npmalafatra.sk/navstevnici/uzavery-turistickych-chodnikov). Najlepší čas je leto a skorá jeseň.",
    "V zime je výstup len pre skúsených, s mačkami a po overení lavínovej situácie na [hzs.sk](https://www.hzs.sk/).",
  ],
  faq: [
    { q: "Ako dlho trvá výstup na Veľký Rozsutec?", a: "Zo Štefanovej asi 7 hodín tam a späť (12,1 km, 1 007 m stúpania)." },
    { q: "Kedy sa na Rozsutec nesmie?", a: "Každý rok od 1. marca do 15. júna, najbližšie od 1. 3. 2027, podľa [NP Malá Fatra](https://www.npmalafatra.sk/navstevnici/uzavery-turistickych-chodnikov)." },
  ],
  sources: [
    { label: "NP Malá Fatra: uzávery turistických chodníkov", url: "https://www.npmalafatra.sk/navstevnici/uzavery-turistickych-chodnikov" },
    { label: "Horská záchranná služba: lavínová situácia", url: "https://www.hzs.sk/" },
  ],
};
