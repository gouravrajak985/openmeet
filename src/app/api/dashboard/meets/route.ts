import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { getUserSessions } from "@/server/services/meet/meet.services";

/**
 * GET /api/dashboard/meets
 * Returns list of sessions (meets and webinars) created by the authenticated user
 * Query: ?type=meet|webinar (optional, returns all if not specified)
 */
async function listMeetsHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized", 401);
    }

    const typeParam = request.nextUrl.searchParams.get("type");
    const type = typeParam === "meet" ? "meet" : typeParam === "webinar" ? "webinar" : undefined;

    const sessions = await getUserSessions(user._id.toString(), type);

    // Transform to public format
    const publicSessions = sessions.map((session) => ({
      meetCode: session.roomCode,
      roomId: session.roomId,
      type: session.type,
      joinType: session.joinType,
      registrationMethod: session.registrationMethod ?? null,
      status: session.status,
      createdAt: session.createdAt,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
    }));

    return ApiResponse.success({ meets: publicSessions });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch sessions");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  listMeetsHandler,
);
