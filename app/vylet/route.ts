import { smartLinkRedirect } from "@/lib/smartLinkRoute";

/** The smart link an AI assistant can write without knowing our addresses (lib/smartLink.ts). */
export function GET(req: Request) {
  return smartLinkRedirect(req, "sk");
}
