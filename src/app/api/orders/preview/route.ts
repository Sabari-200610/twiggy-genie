import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUserId } from "@/lib/auth/session";
import { previewOrder } from "@/lib/domain";
import { handleRouteError, unauthorizedError } from "@/lib/http";

const previewSchema = z.object({
  maxTotal: z.number().int().positive().optional(),
  highValueAck: z.string().min(1).optional(),
});

export async function POST(req: Request) {
  try {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) return unauthorizedError();
    const body = previewSchema.parse(await req.json().catch(() => ({})));
    const preview = await previewOrder(userId, {
      maxTotal: body.maxTotal,
      highValueAck: body.highValueAck,
    });
    return NextResponse.json(preview);
  } catch (err) {
    return handleRouteError(err);
  }
}
