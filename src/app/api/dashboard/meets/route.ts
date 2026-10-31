import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { getUserMeets } from "@/server/services/meet/meet.services";

/**
 * GET /api/dashboard/meets
 * Returns list of meets created by the authenticated user
 */
async function listMeetsHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized", 401);
    }

    const meets = await getUserMeets(user._id.toString());

    // Transform to public format
    const publicMeets = meets.map((meet) => ({
      meetCode: meet.roomCode,
      roomId: meet.roomId,
      status: meet.status,
      createdAt: meet.createdAt,
      startedAt: meet.startedAt,
      endedAt: meet.endedAt,
    }));

    return ApiResponse.success({ meets: publicMeets });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch meets");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  listMeetsHandler,
);
