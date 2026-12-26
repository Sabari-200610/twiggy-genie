import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { placeOrder } from "@/lib/domain";
import { handleRouteError, unauthorizedError } from "@/lib/http";

const placeOrderSchema = z.object({
  confirmationId: z.string().min(1),
});

export async function GET(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const userOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.placedAt));

    return NextResponse.json({ orders: userOrders });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const body = placeOrderSchema.parse(await req.json());
    const order = await placeOrder(userId, body.confirmationId);
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
