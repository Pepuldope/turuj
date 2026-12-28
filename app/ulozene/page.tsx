import type { Metadata } from "next";
import { SavedTripsList } from "@/components/SavedTripsList";
import { SavedCustomRoutes } from "@/components/SavedCustomRoutes";
import { SyncLine } from "@/components/SyncLine";
import { RecordedWalks } from "@/components/WalkRecorder";
import { SiteFooter } from "@/components/SiteFooter";
import { Here, PageBackLink } from "@/components/CameFrom";
import { T } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "Moje výlety",
  robots: { index: false, follow: true },
};

export default function SavedTripsPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 md:max-lg:max-w-none md:max-lg:px-6">
      <div className="flex items-center justify-between gap-3">
        <PageBackLink noTrips />
        <Here label="Moje výlety" translate />
      </div>
      <header className="flex flex-col gap-1">
        <h1 className="text-[1.65rem] leading-tight font-extrabold"><T>Moje výlety</T></h1>
        <SyncLine />
      </header>
      <SavedTripsList />
      <RecordedWalks />
      <SavedCustomRoutes />
      <SiteFooter wide />
    </main>
  );
}
