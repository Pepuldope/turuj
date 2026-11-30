"use client";

import type { ComponentProps, MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { IntentLink } from "@/lib/i18n";

/**
 * A town page's link to a trip. The address search engines see is the trip's own page (/trasa/<slug>),
 * so Google spends its visits on pages it can index; a click still opens the trip with the town as its
 * start (?z=<town>, lib/userLocation.tsx and components/TripBackLink.tsx). Before (30 Nov 2026), the
 * ?z= addresses were 2,679 of Search Console's not-indexed pages ("alternate page with proper canonical").
 * A middle click or "open in new tab" gets the plain page, which then starts from the saved start.
 */
export function TownTripLink({ href, town, onClick, ...rest }: ComponentProps<typeof IntentLink> & { href: string; town?: string }) {
  const router = useRouter();
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (!town || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    router.push(`${href}?z=${encodeURIComponent(town)}`);
  };
  return <IntentLink href={href} onClick={go} {...rest} />;
}
