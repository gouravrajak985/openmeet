import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { getUserRecordings } from "@/server/services/recording/recording.services";

/**
 * GET /api/dashboard/recordings
 * Lists every recording across all of the authenticated user's own sessions
 * (meets and webinars), newest first. Never includes another user's recordings.
 */
async function listRecordingsHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized", 401);
    }

    const recordings = await getUserRecordings(user._id.toString());
    return ApiResponse.success({ recordings });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch recordings");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  listRecordingsHandler,
);
