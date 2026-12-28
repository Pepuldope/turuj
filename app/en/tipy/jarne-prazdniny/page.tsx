import { SpringHolidaysView } from "@/components/SpringHolidaysView";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Spring holidays in Slovakia: day trips with kids within an hour",
  description: "Nice places for the Slovak spring school holidays, within an hour's drive of Bratislava, Košice, Žilina, Banská Bystrica and other towns.",
  path: "/tipy/jarne-prazdniny",
  lang: "en",
});

export default function Page() {
  return <SpringHolidaysView lang="en" />;
}
