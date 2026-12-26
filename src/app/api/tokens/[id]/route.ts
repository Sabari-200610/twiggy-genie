import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { apiTokens } from "@/db/schema";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { handleRouteError, jsonError, unauthorizedError } from "@/lib/http";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const { id } = await context.params;
    const [revoked] = await db
      .update(apiTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(apiTokens.id, id),
          eq(apiTokens.userId, userId),
          isNull(apiTokens.revokedAt)
        )
      )
      .returning({ id: apiTokens.id, revokedAt: apiTokens.revokedAt });

    if (!revoked) {
      return jsonError(
        "TOKEN_NOT_FOUND",
        "API token not found or already revoked.",
        "Check the token ID.",
        404
      );
    }

    return NextResponse.json({ revoked });
  } catch (err) {
    return handleRouteError(err);
  }
}
