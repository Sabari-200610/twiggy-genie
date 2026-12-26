import { NextResponse } from "next/server";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { getMenu } from "@/lib/domain";
import { handleRouteError, unauthorizedError } from "@/lib/http";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();

    const { id } = await context.params;
    const menu = await getMenu(userId, id);
    return NextResponse.json(menu);
  } catch (err) {
    return handleRouteError(err);
  }
}
