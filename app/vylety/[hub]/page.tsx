import type { Metadata } from "next";
import { HubView, allHubs, hubMetadata } from "@/components/HubView";

interface Props {
  params: Promise<{ hub: string }>;
}

// Built ahead from the trip index (lib/hubs.ts); an unknown hub is a 404.
export const dynamicParams = false;
export async function generateStaticParams(): Promise<{ hub: string }[]> {
  return (await allHubs()).filter((h) => !(h.region && h.theme)).map((h) => ({ hub: h.path.split("/")[2] }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return hubMetadata(`/vylety/${(await params).hub}`);
}

/** A region (/vylety/mala-fatra) or a theme nationwide (/vylety/s-detmi). */
export default async function HubPage({ params }: Props) {
  return <HubView path={`/vylety/${(await params).hub}`} />;
}
