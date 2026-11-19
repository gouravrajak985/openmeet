import { NextResponse } from "next/server";
import { AuthenticatedRequest } from "../types/auth.types";
import { logger } from "../utils/logger";
import { RedisError } from "../utils/store";

export interface ApiError extends Error {
  status?: number;
}

/**
 * Global API error handler middleware.
 * Formats caught exceptions into structured JSON responses.
 */
export async function errorHandlerMiddleware(
  req: AuthenticatedRequest,
  err: ApiError,
): Promise<Response> {
  // Handle Redis errors with 503 Service Unavailable
  // Use name check as instanceof can fail across module boundaries in dev mode
  if (err instanceof RedisError || err.name === "RedisError") {
    const cause = (err as RedisError).cause;
    const errMsg = cause instanceof Error ? cause.message : String(cause || err.message);
    logger.error("Redis service unavailable", { error: errMsg, requestId: req.requestId });
    return NextResponse.json({ error: "Service temporarily unavailable" }, { status: 503 });
  }

  const status = err.status || 500;
  const message = err.message || "Internal Server Error";
  const errMsg = err instanceof Error ? err.message : String(err);

  logger.error(`Unhandled API Error - Status ${status}: ${errMsg}`, { requestId: req.requestId });

  return NextResponse.json({ error: message }, { status });
}
