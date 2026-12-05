import type { PlaceGuide } from "./types";

// Draft 5 Dec 2026 from Túruj route data (public/data/trips/devinska-kobyla*.json) and the linked official pages.
export const devinskaKobyla: PlaceGuide = {
  place: "devinska-kobyla",
  verifiedOn: "2026-12-05",
  by: "P.N.",
  draft: true,
  recheckBy: "2027-03-01",
  route: ["**Z Devína spod hradu** je to najkrajšia cesta, s výhľadom na hrad a rieky. S malými deťmi je lepší štart [z Dúbravskej hlavice](/trasa/devinska-kobyla-dubravska-hlavica), kde sa do kopca skoro nejde. [Z Rovnice](/trasa/devinska-kobyla-rovnica) je to stredná cesta. Kto chce ísť dlhšie, vyberie [okruh z Devína](/trasa/devinska-kobyla-devin-pod-hradom-ina-cesta)."],
  sources: [
    { label: "Dopravný podnik Bratislava: cestovné poriadky", url: "https://dpb.sk/" },
    { label: "ŠOP SR: CHKO Malé Karpaty", url: "https://chkomalekarpaty.sopsr.sk/" },
  ],
};
