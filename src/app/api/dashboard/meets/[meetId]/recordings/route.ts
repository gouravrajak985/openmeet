import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { dashboardAccessMiddleware } from "@/server/middleware/dashboard-access-middleware";
import { getSessionRecordings } from "@/server/services/recording/recording.services";

function getMeetIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/dashboard/meets/[meetId]/recordings — meetId is second-to-last
  return segments[segments.length - 2] || null;
}

/**
 * GET /api/dashboard/meets/[meetId]/recordings
 * Lists recordings for a single session, only if it's owned by the
 * authenticated user.
 */
async function listSessionRecordingsHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized", 401);
    }

    const meetId = getMeetIdFromPath(request);
    if (!meetId) {
      throw new ApiError("Session ID is required", 400);
    }

    const recordings = await getSessionRecordings(
      user._id.toString(),
      meetId,
      user.role === "admin",
    );
    if (recordings === null) {
      throw new ApiError("Session not found", 404);
    }

    return ApiResponse.success({ recordings });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch session recordings");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, dashboardAccessMiddleware],
  listSessionRecordingsHandler,
);
