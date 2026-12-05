import type { PlaceGuide } from "./types";

// Draft 5 Dec 2026 from Túruj route data (public/data/trips/oravsky-hrad*.json) and Oravské múzeum's pages.
export const oravskyHrad: PlaceGuide = {
  place: "oravsky-hrad",
  verifiedOn: "2026-12-05",
  by: "P.N.",
  draft: true,
  recheckBy: "2027-03-01",
  route: [
    "Oravský hrad je skôr návšteva než túra: z parkoviska pod hradom je to ku vchodu 600 m tam a späť, asi 15 minút chôdze. Na hrade sa chodí so sprievodcom, hlavná prehliadka trvá podľa [Oravského múzea](https://oravskemuzeum.sk/en/exhibition/orava-castle/opening-hours) asi 60 minút.",
    "Ak chcete k hradu aj poriadnu túru, vyberte [celodennú cestu z Príslopu](/trasa/oravsky-hrad-prislop): 15,7 km a 925 m stúpania, asi 7 hodín.",
  ],
  parking: [
    "Pod hradom v Oravskom Podzámku je platené parkovisko. Autobusom sa dá prísť na zastávku Oravský Podzámok, námestie, spoje nájdete na [cp.sk](https://cp.sk/).",
  ],
  when: [
    "Hrad nie je otvorený každý deň v roku. Podľa [Oravského múzea](https://oravskemuzeum.sk/en/exhibition/orava-castle/opening-hours) (stav 5. 12. 2026) je zatvorený 24. až 26. 12. a väčšinu apríla, inak sa v zime chodí od 9:00 do 15:00. Pred cestou si skontrolujte hodiny a vstupné na tej istej stránke.",
  ],
  faq: [
    { q: "Ako dlho trvá prehliadka Oravského hradu?", a: "Hlavná prehliadka trvá asi 60 minút, k tomu 15 minút chôdze z parkoviska a späť." },
    { q: "Dá sa na Oravský hrad prísť autobusom?", a: "Áno, zastávka Oravský Podzámok, námestie je pod hradom." },
  ],
  sources: [
    { label: "Oravské múzeum: Oravský hrad, otváracie hodiny", url: "https://oravskemuzeum.sk/en/exhibition/orava-castle/opening-hours" },
    { label: "cp.sk: cestovné poriadky", url: "https://cp.sk/" },
  ],
};
