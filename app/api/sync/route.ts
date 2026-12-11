import { currentAccount } from "@/lib/auth";
import { refuseOnPreview } from "@/lib/previewGuard";
import { OTHER_SITE, TOO_MANY, fromOtherSite, overAccountLimit, declaredTooBig } from "@/lib/routeGuard";
import { MAX_REQUEST } from "@/lib/syncMerge";
import type { SyncRequest } from "@/lib/syncMerge";
import { checkAccount, syncAccountText } from "@/lib/syncStore";

// Account sync: one POST carries a device's saved trips and visits and answers with what it is
// missing (lib/syncStore.ts). Only for a signed-in account, and only on the live site.

export async function POST(request: Request): Promise<Response> {
  const preview = refuseOnPreview(request);
  if (preview) return preview;
  if (fromOtherSite(request)) return OTHER_SITE();
  const headers = { "Cache-Control": "no-store" };
  try {
    const account = await currentAccount(request);
    if (!account) return Response.json({ ok: false, error: "signedout" }, { status: 401, headers });
    // Per account, not per address (outside review A1): the daily write budget is in lib/syncStore.ts.
    if (await overAccountLimit(account.id, "sync")) return TOO_MANY();
    if (declaredTooBig(request, MAX_REQUEST * 4)) return Response.json({ ok: false, error: "big" }, { status: 413, headers });
    const text = await request.text();
    if (text.length > MAX_REQUEST) return Response.json({ ok: false, error: "big" }, { status: 413, headers });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) return Response.json({ ok: false, error: "bad" }, { status: 400, headers });
    // Only "anything new?" (outside review A62): one row read.
    const req = body as SyncRequest;
    if (typeof req.check === "number" && req.plans === undefined && req.visits === undefined) return Response.json(await checkAccount(account.id, req.check), { headers });
    // The answer is built from the stored text (outside review A19).
    return new Response(await syncAccountText(account.id, body as SyncRequest), { headers: { ...headers, "Content-Type": "application/json" } });
  } catch (err) {
    console.warn("[sync] failed:", err);
    return Response.json({ ok: false, error: "off" }, { status: 500, headers });
  }
}
