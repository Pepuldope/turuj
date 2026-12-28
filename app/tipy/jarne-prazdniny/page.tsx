import { SpringHolidaysView } from "@/components/SpringHolidaysView";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Kam cez jarné prázdniny: výlety s deťmi do hodiny autom",
  description: "Pekné miesta na jarné prázdniny do hodiny autom z Bratislavy, Košíc, Žiliny, Banskej Bystrice a ďalších miest. S parkovaním, autobusom či vlakom a časom, kedy najneskôr vyraziť.",
  path: "/tipy/jarne-prazdniny",
});

/** One address every year (research 06 §8.1); lib/springHolidays.ts has this year's weeks. */
export default function SpringHolidaysPage() {
  return <SpringHolidaysView lang="sk" />;
}
