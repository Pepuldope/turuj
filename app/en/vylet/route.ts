import { smartLinkRedirect } from "@/lib/smartLinkRoute";

/** The English smart link: /en/vylet?to=…&from=…&date=…&kids=1 (lib/smartLink.ts). */
export function GET(req: Request) {
  return smartLinkRedirect(req, "en");
}
