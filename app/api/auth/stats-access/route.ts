import { refuseOnPreview } from "@/lib/previewGuard";
import { cleanEmail, currentAccount, grantStats } from "@/lib/auth";
import { OTHER_SITE, fromOtherSite } from "@/lib/routeGuard";

// "Dať prístup" on /statistiky: an account that may see the numbers lets another account see them
// too (by its email; that account must have signed in once). Nobody can grant it to themselves.
// The email is never logged.

export async function POST(request: Request): Promise<Response> {
  const preview = refuseOnPreview(request);
  if (preview) return preview;
  if (fromOtherSite(request)) return OTHER_SITE();
  const headers = { "Cache-Control": "no-store" };
  try {
    const me = await currentAccount(request);
    if (!me?.stats) return Response.json({ ok: false, error: "denied" }, { status: 403, headers });
    const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
    const email = cleanEmail(body?.email);
    if (!email) return Response.json({ ok: false, error: "bad" }, { status: 400, headers });
    if (!(await grantStats(email))) return Response.json({ ok: false, error: "unknown" }, { status: 404, headers });
    return Response.json({ ok: true }, { headers });
  } catch {
    console.warn("[auth] stats access failed");
    return Response.json({ ok: false, error: "off" }, { status: 500, headers });
  }
}
