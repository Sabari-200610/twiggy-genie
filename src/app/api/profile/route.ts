import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import {
  CITY_CENTROIDS,
  getUserProfileOrThrow,
  normalizeAllergens,
} from "@/lib/domain";
import { handleRouteError, unauthorizedError } from "@/lib/http";

const updateProfileSchema = z.object({
  address: z.string().min(2).optional(),
  city: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().positive().nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();
    const profile = await getUserProfileOrThrow(userId);
    return NextResponse.json({ profile });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const body = updateProfileSchema.parse(await req.json());
    const existing = await getUserProfileOrThrow(userId);

    let city = existing.city;
    let lat = existing.lat;
    let lng = existing.lng;
    if (body.city) {
      const matched = Object.keys(CITY_CENTROIDS).find(
        (c) => c.toLowerCase() === body.city!.trim().toLowerCase()
      );
      if (matched) {
        city = matched;
        lat = CITY_CENTROIDS[matched].lat;
        lng = CITY_CENTROIDS[matched].lng;
      }
    }

    const [updated] = await db
      .update(profiles)
      .set({
        address: body.address?.trim() ?? existing.address,
        city,
        lat,
        lng,
        diet: body.diet ?? existing.diet,
        allergens: body.allergens
          ? normalizeAllergens(body.allergens)
          : existing.allergens,
        defaultBudget:
          body.defaultBudget !== undefined
            ? body.defaultBudget
            : existing.defaultBudget,
        updatedAt: new Date(),
      })
      .where(eq(profiles.userId, userId))
      .returning();

    return NextResponse.json({ profile: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
