import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { addToCart, viewCart } from "@/lib/domain";
import { handleRouteError, unauthorizedError } from "@/lib/http";

const addToCartSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(0).max(50),
});

export async function GET(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();
    const cart = await viewCart(userId);
    return NextResponse.json({ cart });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();
    const body = addToCartSchema.parse(await req.json());
    const cart = await addToCart(userId, body.dishId, body.quantity);
    return NextResponse.json({ cart });
  } catch (err) {
    return handleRouteError(err);
  }
}
