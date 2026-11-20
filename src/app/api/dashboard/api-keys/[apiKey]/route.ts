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
  // .../api/dashboard/api-keys/[apiKey] — apiKey is last
  return segments[segments.length - 1] || null;
}

/**
 * DELETE /api/dashboard/api-keys/[apiKey]
 * Revokes an API key immediately and irreversibly. Only the owning user may revoke it.
 */
async function revokeApiKeyHandler(request: UserAuthenticatedRequest): Promise<Response> {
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
      return ApiResponse.success({ apiKey, revoked: true }, "API key already revoked");
    }

    const ok = await ApiClientService.revokeClient(apiKey, "Revoked by owner via dashboard");
    if (!ok) {
      throw new ApiError("Failed to revoke API key", 500);
    }

    return ApiResponse.success({ apiKey, revoked: true }, "API key revoked");
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to revoke API key");
  }
}

export const DELETE = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, dashboardAccessMiddleware],
  revokeApiKeyHandler,
);
