import { NextResponse } from "next/server";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { searchRestaurants } from "@/lib/domain";
import { handleRouteError, unauthorizedError } from "@/lib/http";

export async function GET(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const { searchParams } = new URL(req.url);
    const num = (k: string) => {
      const v = searchParams.get(k);
      return v !== null && v !== "" ? Number(v) : undefined;
    };

    const results = await searchRestaurants(userId, {
      cuisine: searchParams.get("cuisine") ?? undefined,
      veg: searchParams.get("veg") === "true" ? true : undefined,
      maxPrice: num("max_price"),
      minRating: num("min_rating"),
      maxEtaMin: num("max_eta_min"),
      spice: num("spice"),
      query: searchParams.get("query") ?? undefined,
    });

    return NextResponse.json({ restaurants: results });
  } catch (err) {
    return handleRouteError(err);
  }
}
