"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { nativeApp } from "@/lib/nativeApp";
import { COUNTED_HOSTS, UMAMI_WEBSITE_ID } from "@/lib/site";

/** Umami's tag for visits from the Túruj iPhone app: the dashboard's Tag filter shows them apart from the website. */
export const APP_TAG = "ios-app";

/**
 * Umami Cloud: visits, sources and product events (lib/analytics.ts). No
 * cookies, nothing stored on the device, so no consent banner. Loads only when
 * a website ID is set, and counts only on the real site's hosts.
 *
 * Inside the iPhone app every view and event carries the tag "ios-app" (Umami's data-tag), so the
 * app's users can be filtered on their own. The app's window.TurujApp is there before the page's
 * scripts run, but only the browser can see it, so the script is added after the first render
 * (events sent before then wait in lib/analytics.ts).
 */
export function Analytics() {
  const [tag, setTag] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTag(nativeApp() ? APP_TAG : "");
  }, []);
  if (!UMAMI_WEBSITE_ID || tag === null) return null;
  return (
    <Script
      src="https://cloud.umami.is/script.js"
      strategy="afterInteractive"
      data-website-id={UMAMI_WEBSITE_ID}
      data-domains={COUNTED_HOSTS.join(",")}
      {...(tag ? { "data-tag": tag } : {})}
    />
  );
}
