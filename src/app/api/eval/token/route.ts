import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { apiTokens, profiles, users } from "@/db/schema";
import { generateBearerToken, hashToken } from "@/lib/auth/crypto";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { CITY_CENTROIDS, normalizeAllergens } from "@/lib/domain";
import { handleRouteError, jsonError } from "@/lib/http";

const evalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1),
  budget: z.number().int().positive().nullable().optional(),
});

export async function POST(req: Request) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "local";

    const rl = await checkRateLimit(`eval_token:${ip}`, 120, 60);
    if (!rl.allowed) {
      return jsonError(
        "RATE_LIMITED",
        "Too many eval token requests.",
        `Retry after ${rl.resetAt.toISOString()}.`,
        429
      );
    }

    const body = evalTokenSchema.parse(await req.json());
    const canonicalCity = Object.keys(CITY_CENTROIDS).find(
      (c) => c.toLowerCase() === body.city.trim().toLowerCase()
    );
    if (!canonicalCity) {
      return jsonError(
        "INVALID_CITY",
        `Unsupported city: ${body.city}.`,
        `Choose one of: ${Object.keys(CITY_CENTROIDS).join(", ")}.`,
        400
      );
    }

    const coords = CITY_CENTROIDS[canonicalCity];
    const email = `eval_${crypto.randomBytes(8).toString("hex")}@eval.twiggy.local`;
    const rawToken = generateBearerToken();

    const [user] = await db
      .insert(users)
      .values({
        email,
        passwordHash: "eval-user-no-login",
      })
      .returning({ id: users.id });

    await Promise.all([
      db.insert(profiles).values({
        userId: user.id,
        address: `Eval Center, ${canonicalCity}`,
        city: canonicalCity,
        lat: coords.lat,
        lng: coords.lng,
        diet: body.diet,
        allergens: normalizeAllergens(body.allergens),
        defaultBudget: body.budget ?? null,
      }),
      db.insert(apiTokens).values({
        userId: user.id,
        tokenHash: hashToken(rawToken),
        label: "eval",
      }),
    ]);

    return NextResponse.json({ token: rawToken });
  } catch (err) {
    return handleRouteError(err);
  }
}
