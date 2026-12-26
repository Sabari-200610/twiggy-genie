import { sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";

/**
 * Postgres-backed fixed-window rate limiter suitable for serverless (Vercel).
 * Returns { allowed, remaining, resetAt }.
 */
export async function checkRateLimit(
  key: string,
  limit = 120,
  windowSeconds = 60,
  now: Date = new Date()
): Promise<{ allowed: boolean; remaining: number; resetAt: Date }> {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const windowStartIso = windowStart.toISOString();
  const resetAt = new Date(windowStart.getTime() + windowMs);

  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.windowStart} < ${windowStartIso}::timestamptz THEN 1 ELSE ${rateLimits.count} + 1 END`,
        windowStart: sql`CASE WHEN ${rateLimits.windowStart} < ${windowStartIso}::timestamptz THEN ${windowStartIso}::timestamptz ELSE ${rateLimits.windowStart} END`,
      },
    })
    .returning();

  const count = row?.count ?? 1;
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    resetAt,
  };
}
