import { and, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { apiTokens, conversations } from "@/db/schema";
import { generateBearerToken, hashToken } from "@/lib/auth/crypto";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { runGenieTurn } from "@/lib/genie/agent";
import { handleRouteError, unauthorizedError } from "@/lib/http";

export const maxDuration = 60;

const chatSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().min(1).max(2000),
});

async function ensureMcpToken(userId: string): Promise<{
  token: string;
  setCookie: boolean;
}> {
  const cookieStore = await cookies();
  const existing = cookieStore.get("twg_mcp")?.value;
  if (existing) {
    const [valid] = await db
      .select({ id: apiTokens.id })
      .from(apiTokens)
      .where(
        and(
          eq(apiTokens.tokenHash, hashToken(existing)),
          eq(apiTokens.userId, userId),
          isNull(apiTokens.revokedAt)
        )
      );
    if (valid) {
      return { token: existing, setCookie: false };
    }
  }

  const raw = generateBearerToken();
  await db.insert(apiTokens).values({
    userId,
    tokenHash: hashToken(raw),
    label: "genie-web",
  });
  return { token: raw, setCookie: true };
}

export async function POST(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const body = chatSchema.parse(await req.json());
    let conversationId = body.conversationId;

    if (!conversationId) {
      const [created] = await db
        .insert(conversations)
        .values({
          userId,
          title: body.message.slice(0, 60),
        })
        .returning({ id: conversations.id });
      conversationId = created.id;
    }

    const { token: mcpToken, setCookie } = await ensureMcpToken(userId);
    const url = new URL(req.url);
    const mcpBaseUrl = `${url.protocol}//${url.host}`;

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (obj: unknown) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
        };

        try {
          send({ type: "meta", data: { conversationId } });
          await runGenieTurn({
            userId,
            conversationId: conversationId!,
            userMessage: body.message,
            mcpBaseUrl,
            mcpBearerToken: mcpToken,
            onEvent: send,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const isRateLimit =
            msg.includes("429") ||
            msg.toLowerCase().includes("rate limit") ||
            msg.toLowerCase().includes("quota");
          send({
            type: "error",
            data: {
              code: isRateLimit ? "GEMINI_RATE_LIMIT" : "CHAT_ERROR",
              message: isRateLimit
                ? "Gemini API rate limit reached. Please wait a few seconds and try again."
                : msg,
            },
          });
        } finally {
          controller.close();
        }
      },
    });

    const headers = new Headers({
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache",
    });
    if (setCookie) {
      const secureFlag = process.env.NODE_ENV === "production" ? "; Secure" : "";
      headers.append(
        "Set-Cookie",
        `twg_mcp=${mcpToken}; Path=/; HttpOnly; SameSite=Lax${secureFlag}`
      );
    }

    return new Response(stream, { status: 200, headers });
  } catch (err) {
    return handleRouteError(err);
  }
}
