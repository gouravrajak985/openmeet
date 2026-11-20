import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { dashboardAccessMiddleware } from "@/server/middleware/dashboard-access-middleware";
import { ApiClientService } from "@/server/services/auth/api-client";

function getApiKeyFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/dashboard/api-keys/[apiKey]/rotate — apiKey is second-to-last
  return segments[segments.length - 2] || null;
}

/**
 * POST /api/dashboard/api-keys/[apiKey]/rotate
 * Mints a new secret for an existing key (same apiKey, domains, and limits).
 * The new secret is returned once and never stored in plaintext.
 */
async function rotateApiKeyHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      throw new ApiError("Unauthorized", 401);
    }

    const apiKey = getApiKeyFromPath(request);
    if (!apiKey) {
      throw new ApiError("API key is required", 400);
    }

    const client = await ApiClientService.getClientByApiKey(apiKey);
    // createdBy is stored as a Mongoose ObjectId at runtime despite the
    // string-typed interface, so it must be stringified before comparing.
    if (!client || client.createdBy?.toString() !== user._id.toString()) {
      throw new ApiError("API key not found", 404);
    }
    if (client.revoked) {
      throw new ApiError("Cannot rotate a revoked key", 409);
    }

    // Hard cutover: a self-service, security-motivated rotation must not
    // leave the old secret valid via the grace-period fallback.
    const result = await ApiClientService.rotateSecret(apiKey, true);
    if (!result) {
      throw new ApiError("Failed to rotate API key secret", 500);
    }

    return ApiResponse.success(
      { apiKey, clientSecret: result.newPlaintextSecret },
      "API key secret rotated",
    );
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to rotate API key secret");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, dashboardAccessMiddleware],
  rotateApiKeyHandler,
);
