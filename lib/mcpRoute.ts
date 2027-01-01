import { isoDate } from "@/lib/days";
import { handleMcp, type McpData } from "@/lib/mcp";
import { TOO_MANY, declaredTooBig, overCallLimit } from "@/lib/routeGuard";
import { SITE_URL } from "@/lib/site";
import { tripNames } from "@/lib/smartLinkRoute";
import { listTrips } from "@/lib/tripDb";
import { getAllTrips } from "@/lib/tripFiles";
import { getTowns } from "@/lib/trips";

let withRules: Promise<Set<string>> | null = null;
function slugsWithRules(): Promise<Set<string>> {
  withRules ??= getAllTrips().then((all) => new Set(all.filter((t) => t.closure_rule_ids.length > 0).map((t) => t.slug)));
  return withRules;
}

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

/** POST /mcp: Túruj's MCP server for AI assistants (lib/mcp.ts). GET has no event stream here (405, as the spec allows). */
export async function mcpEndpoint(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { Allow: "POST, OPTIONS" } });
  if (req.method !== "POST") return new Response("Túruj MCP server: POST JSON-RPC here (https://turuj.sk/llms.txt).", { status: 405, headers: { Allow: "POST, OPTIONS", "Content-Type": "text/plain; charset=utf-8" } });
  if (declaredTooBig(req, 16_384)) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Too large" } }, { status: 413 });
  let msg: unknown;
  try {
    const text = await req.text();
    if (text.length > 16_384) throw new Error("too large");
    msg = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers: HEADERS });
  }
  if (Array.isArray(msg)) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Batches are not supported" } }, { status: 400, headers: HEADERS });
  // A tool call reads the whole trip list: the same per-address limit as /api/vylety.
  if ((msg as { method?: string })?.method === "tools/call" && (await overCallLimit(req, "vylety"))) return TOO_MANY();
  const rules = await slugsWithRules();
  const data: McpData = {
    today: isoDate(new Date()),
    siteUrl: new URL(req.url).hostname.endsWith(".workers.dev") ? new URL(req.url).origin : SITE_URL,
    towns: getTowns(),
    names: tripNames,
    list: async (town, date) => (await listTrips({ town, date, limit: 5000 })).trips,
    hasRules: (slug) => rules.has(slug),
  };
  const answer = await handleMcp(msg as Parameters<typeof handleMcp>[0], data);
  if (answer === null) return new Response(null, { status: 202 });
  return Response.json(answer, { headers: HEADERS });
}
