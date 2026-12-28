import type { Metadata } from "next";
import { NotificationsPage } from "@/components/NotificationsPage";
import { SiteFooter } from "@/components/SiteFooter";
import { Here, PageBackLink } from "@/components/CameFrom";

export const metadata: Metadata = {
  title: "Upozornenia",
  robots: { index: false, follow: true },
};

export default function NotificationsRoute() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6">
      <div className="flex items-center justify-between gap-3">
        <PageBackLink />
        <Here label="Upozornenia" translate />
      </div>
      <NotificationsPage />
      <SiteFooter wide />
    </main>
  );
}
