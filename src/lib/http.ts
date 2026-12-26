import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { DomainError } from "@/lib/domain";

export function jsonError(
  code: string,
  message: string,
  suggestion: string,
  status = 400
) {
  return NextResponse.json({ code, message, suggestion }, { status });
}

export function unauthorizedError(
  message = "Authentication required.",
  suggestion = "Sign in or provide a valid Bearer token."
) {
  return jsonError("UNAUTHORIZED", message, suggestion, 401);
}

export function handleRouteError(err: unknown) {
  if (err instanceof DomainError) {
    return NextResponse.json(err.toJSON(), { status: err.statusCode });
  }
  if (err instanceof ZodError) {
    return jsonError(
      "VALIDATION_ERROR",
      err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      "Check your request parameters and try again.",
      400
    );
  }
  console.error("Unhandled route error:", err);
  return jsonError(
    "INTERNAL_ERROR",
    "An unexpected error occurred.",
    "Please try again.",
    500
  );
}
