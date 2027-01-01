import { mcpEndpoint } from "@/lib/mcpRoute";

/** Túruj's MCP server for AI assistants (lib/mcp.ts); on Cloudflare worker.ts answers it without Next.js. */
export const POST = mcpEndpoint;
export const GET = mcpEndpoint;
export const OPTIONS = mcpEndpoint;
