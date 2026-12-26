import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { authenticateBearerToken } from "@/lib/auth/session";
import { unauthorizedError } from "@/lib/http";
import { createTwiggyMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, mcp-session-id, mcp-protocol-version",
  "Access-Control-Expose-Headers": "mcp-session-id",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function handleMcpRequest(req: Request): Promise<Response> {
  const userId = await authenticateBearerToken(req);
  if (!userId) {
    return withCors(
      unauthorizedError(
        "Missing, invalid, or revoked MCP bearer token.",
        "Pass a valid Authorization: Bearer <token> header."
      )
    );
  }

  const server = createTwiggyMcpServer(userId);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  await server.connect(transport);
  const res = await transport.handleRequest(req);
  return withCors(res);
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  return handleMcpRequest(req);
}

export async function GET(req: Request) {
  return handleMcpRequest(req);
}

export async function DELETE(req: Request) {
  return handleMcpRequest(req);
}
