import { NextResponse } from "next/server";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { cancelOrder } from "@/lib/domain";
import { handleRouteError, unauthorizedError } from "@/lib/http";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const { id } = await context.params;
    const order = await cancelOrder(userId, id);
    return NextResponse.json({ order });
  } catch (err) {
    return handleRouteError(err);
  }
}
