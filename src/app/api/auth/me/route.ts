import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { profiles, users } from "@/db/schema";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { handleRouteError, unauthorizedError } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const [[user], [profile]] = await Promise.all([
      db
        .select({ id: users.id, email: users.email, createdAt: users.createdAt })
        .from(users)
        .where(eq(users.id, userId)),
      db.select().from(profiles).where(eq(profiles.userId, userId)),
    ]);

    if (!user) return unauthorizedError();

    return NextResponse.json({ user, profile });
  } catch (err) {
    return handleRouteError(err);
  }
}
