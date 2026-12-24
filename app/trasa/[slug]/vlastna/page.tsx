import type { Metadata } from "next";
import { CustomRoutePage, customRouteMetadata } from "@/components/CustomRoutePage";

interface Props {
  params: Promise<{ slug: string }>;
}

// "Vlastná trasa" (custom route): drawn on the first visit, then served from the page cache (lib/pageCache.ts).
export const dynamicParams = true;
export async function generateStaticParams(): Promise<{ slug: string }[]> {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return customRouteMetadata((await params).slug, "sk");
}

export default async function CustomRouteRoute({ params }: Props) {
  return <CustomRoutePage slug={(await params).slug} lang="sk" />;
}
