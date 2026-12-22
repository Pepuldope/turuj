import { TownsIndex } from "@/components/TownsIndex";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-static";

export const metadata = pageMetadata({
  title: "Výlety z miest na Slovensku",
  description: "Jednodňové výlety do hôr a prírody podľa mesta, odkiaľ idete: Bratislava, Košice, Žilina, Nitra a ďalších vyše 130 miest.",
  path: "/vylety-z",
});

export default function TownsPage() {
  return <TownsIndex lang="sk" />;
}
