import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { authenticateBearerToken } from "@/lib/auth/session";
import { unauthorizedError } from "@/lib/http";
import { createTwiggyMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";

async function handleMcpRequest(req: Request): Promise<Response> {
  const userId = await authenticateBearerToken(req);
  if (!userId) {
    return unauthorizedError(
      "Missing, invalid, or revoked MCP bearer token.",
      "Pass a valid Authorization: Bearer <token> header."
    );
  }

  const server = createTwiggyMcpServer(userId);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  await server.connect(transport);
  return transport.handleRequest(req);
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
