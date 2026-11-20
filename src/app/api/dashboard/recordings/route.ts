import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { dashboardAccessMiddleware } from "@/server/middleware/dashboard-access-middleware";
import {
  getUserRecordings,
  getAllRecordings,
} from "@/server/services/recording/recording.services";

/**
 * GET /api/dashboard/recordings
 * Admins get every recording across every user's sessions, tagged with its
 * creator. Everyone else only ever sees their own.
 */
async function listRecordingsHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized", 401);
    }

    const recordings =
      user.role === "admin"
        ? await getAllRecordings()
        : await getUserRecordings(user._id.toString());
    return ApiResponse.success({ recordings });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch recordings");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, dashboardAccessMiddleware],
  listRecordingsHandler,
);
