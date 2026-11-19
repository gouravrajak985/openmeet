import { NextResponse } from "next/server";
import { AuthenticatedRequest, NextMiddleware } from "../types/auth.types";
import { RateLimitService } from "../services/auth/rate-limit";
import { logger } from "../utils/logger";

/**
 * Per-IP rate limiting for endpoints that have no authenticated API client
 * (the browser-facing /api/server/* routes). The Origin check on those routes
 * is spoofable by non-browser clients, so treat them as public and throttle
 * by IP.
 */
export async function ipRateLimitMiddleware(
  request: AuthenticatedRequest,
  next: NextMiddleware,
): Promise<Response> {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  // If Redis is down or slow, let the request through instead of returning 503:
  // this limit only throttles abuse, and blocking every student from joining a
  // class because the rate-limit store is unhealthy is the worse outcome.
  // (Replay/nonce protection and API-key limits still fail closed.)
  let allowed = true;
  let reset: number | undefined;
  try {
    ({ allowed, reset } = await RateLimitService.checkIpRateLimit(ip));
  } catch (error) {
    logger.warn("IP rate limit skipped: rate-limit store unavailable", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  if (!allowed) {
    const response = NextResponse.json({ error: "Too Many Requests" }, { status: 429 });
    response.headers.set("Retry-After", (reset || 60).toString());
    return response;
  }

  return await next();
}
