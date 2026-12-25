"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { langOfPath } from "@/lib/lang";
import { nativeApp } from "@/lib/nativeApp";
import { useSavedTrips } from "@/lib/savedTrips";
import { sendWidgetFeed, widgetFeed } from "@/lib/widgetFeed";

/**
 * Keeps the iPhone app's Home Screen widget in step with the saved plans (lib/widgetFeed.ts): on every page, each
 * time the list changes (saved, moved, removed, synced from the account). In a browser, and in an app build
 * without the widget, it does nothing.
 */
export function WidgetSync() {
  const { trips } = useSavedTrips();
  const lang = langOfPath(usePathname() ?? "/");
  useEffect(() => {
    void sendWidgetFeed(nativeApp(), widgetFeed(trips, lang));
  }, [trips, lang]);
  return null;
}
