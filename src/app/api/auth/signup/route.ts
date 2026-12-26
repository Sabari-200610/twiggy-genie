import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { apiTokens, profiles, users } from "@/db/schema";
import {
  generateBearerToken,
  hashPassword,
  hashToken,
} from "@/lib/auth/crypto";
import { setSessionCookie } from "@/lib/auth/session";
import { CITY_CENTROIDS, normalizeAllergens } from "@/lib/domain";
import { handleRouteError, jsonError } from "@/lib/http";

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  address: z.string().min(2).default("Default Address"),
  city: z.string().default("Bengaluru"),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  defaultBudget: z.number().int().positive().nullable().optional(),
});

export async function POST(req: Request) {
  try {
    const body = signupSchema.parse(await req.json());
    const email = body.email.trim().toLowerCase();

    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email));
    if (existing) {
      return jsonError(
        "EMAIL_EXISTS",
        "An account with this email already exists.",
        "Log in instead or use a different email.",
        409
      );
    }

    const canonicalCity =
      Object.keys(CITY_CENTROIDS).find(
        (c) => c.toLowerCase() === body.city.trim().toLowerCase()
      ) ?? "Bengaluru";
    const coords = CITY_CENTROIDS[canonicalCity];
    const passwordHash = await hashPassword(body.password);
    const rawToken = generateBearerToken();

    const [user] = await db
      .insert(users)
      .values({ email, passwordHash })
      .returning();

    await Promise.all([
      db.insert(profiles).values({
        userId: user.id,
        address: body.address.trim(),
        city: canonicalCity,
        lat: coords.lat,
        lng: coords.lng,
        diet: body.diet,
        allergens: normalizeAllergens(body.allergens),
        defaultBudget: body.defaultBudget ?? null,
      }),
      db.insert(apiTokens).values({
        userId: user.id,
        tokenHash: hashToken(rawToken),
        label: "initial",
      }),
    ]);

    const res = NextResponse.json(
      {
        user: { id: user.id, email: user.email },
        mcpToken: rawToken,
      },
      { status: 201 }
    );
    setSessionCookie(res, user.id);
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
