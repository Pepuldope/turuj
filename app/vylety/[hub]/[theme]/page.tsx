import type { Metadata } from "next";
import { HubView, allHubs, hubMetadata } from "@/components/HubView";

interface Props {
  params: Promise<{ hub: string; theme: string }>;
}

export const dynamicParams = false;
export async function generateStaticParams(): Promise<{ hub: string; theme: string }[]> {
  return (await allHubs()).filter((h) => h.region && h.theme).map((h) => ({ hub: h.region!, theme: h.theme!.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hub, theme } = await params;
  return hubMetadata(`/vylety/${hub}/${theme}`);
}

/** A theme within a region: /vylety/mala-fatra/s-detmi. */
export default async function RegionThemePage({ params }: Props) {
  const { hub, theme } = await params;
  return <HubView path={`/vylety/${hub}/${theme}`} />;
}
