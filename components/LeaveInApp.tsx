"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { nativeApp } from "@/lib/nativeApp";

/** Pages that name a price (Túruj+) are not for the iPhone app: in the EU App Store a paid offer
 *  sold outside the app may not be shown in it (App Review Guidelines 3.1.1, 3.1.3). The app goes home instead. */
export function LeaveInApp() {
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (nativeApp()) router.replace(path.startsWith("/en") ? "/en" : "/");
  }, [router, path]);
  return null;
}
