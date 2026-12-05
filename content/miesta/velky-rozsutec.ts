import type { PlaceGuide } from "./types";

// Draft 5 Dec 2026 from Túruj route data (public/data/trips/velky-rozsutec*.json), data/closure-rules.json
// (malafatra-jarna-uzavera, verified 23 Nov 2026) and NP Malá Fatra's page.
export const velkyRozsutec: PlaceGuide = {
  place: "velky-rozsutec",
  verifiedOn: "2026-12-05",
  by: "P.N.",
  draft: true,
  recheckBy: "2027-02-20",
  route: ["**Zo Štefanovej** je to klasická cesta s parkoviskom aj autobusom. [Z Petrovej](/trasa/velky-rozsutec-petrova-janosikov-dvor) zo severu je menej ľudí, ale aj viac do kopca. Je to celodenná túra s vyše 1 000 m stúpania, nie pre malé deti ani úplných začiatočníkov."],
  sources: [
    { label: "NP Malá Fatra: uzávery turistických chodníkov", url: "https://www.npmalafatra.sk/navstevnici/uzavery-turistickych-chodnikov" },
    { label: "Horská záchranná služba: lavínová situácia", url: "https://www.hzs.sk/" },
  ],
};
