import { and, asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { handleRouteError, unauthorizedError } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (id) {
      const [conv] = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
      if (!conv) {
        return NextResponse.json({ conversation: null, messages: [] });
      }
      const msgs = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conv.id))
        .orderBy(asc(messages.turnIndex), asc(messages.createdAt));
      return NextResponse.json({ conversation: conv, messages: msgs });
    }

    const list = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, userId))
      .orderBy(desc(conversations.updatedAt));

    return NextResponse.json({ conversations: list });
  } catch (err) {
    return handleRouteError(err);
  }
}
