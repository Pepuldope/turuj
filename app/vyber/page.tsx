import type { Metadata } from "next";
import { Suspense } from "react";
import { ParkFirstPage } from "@/app/vyber/ParkFirstPage";

// EXPERIMENT (preview only, Peter 12 Dec 2026): car park first, then routes, then stops, then the day.
// One static page; the place comes in ?t=<slug> and is loaded in the browser (components/ParkFirst.tsx).
export const metadata: Metadata = { title: "Skúšobný postup | Túruj", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ParkFirstPage />
    </Suspense>
  );
}
