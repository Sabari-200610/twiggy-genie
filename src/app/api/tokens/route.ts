import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { apiTokens } from "@/db/schema";
import { generateBearerToken, hashToken } from "@/lib/auth/crypto";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { handleRouteError, unauthorizedError } from "@/lib/http";

const createTokenSchema = z.object({
  label: z.string().min(1).max(60).default("default"),
});

export async function GET(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const rows = await db
      .select({
        id: apiTokens.id,
        label: apiTokens.label,
        createdAt: apiTokens.createdAt,
        revokedAt: apiTokens.revokedAt,
      })
      .from(apiTokens)
      .where(eq(apiTokens.userId, userId))
      .orderBy(desc(apiTokens.createdAt));

    return NextResponse.json({ tokens: rows });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const body = createTokenSchema.parse(await req.json().catch(() => ({})));
    const rawToken = generateBearerToken();

    const [created] = await db
      .insert(apiTokens)
      .values({
        userId,
        tokenHash: hashToken(rawToken),
        label: body.label.trim(),
      })
      .returning({
        id: apiTokens.id,
        label: apiTokens.label,
        createdAt: apiTokens.createdAt,
      });

    return NextResponse.json({ token: rawToken, metadata: created }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
