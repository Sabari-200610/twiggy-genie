import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { verifyPassword } from "@/lib/auth/crypto";
import { setSessionCookie } from "@/lib/auth/session";
import { handleRouteError, jsonError } from "@/lib/http";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = loginSchema.parse(await req.json());
    const email = body.email.trim().toLowerCase();

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email));

    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      return jsonError(
        "INVALID_CREDENTIALS",
        "Invalid email or password.",
        "Check your email and password and try again.",
        401
      );
    }

    const res = NextResponse.json({
      user: { id: user.id, email: user.email },
    });
    setSessionCookie(res, user.id);
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
