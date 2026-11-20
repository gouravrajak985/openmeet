import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { dashboardAccessMiddleware } from "@/server/middleware/dashboard-access-middleware";
import { getUserSessions, getAllSessions } from "@/server/services/meet/meet.services";

/**
 * GET /api/dashboard/meets
 * Admins get every session across every user, tagged with its creator.
 * Everyone else gets only their own sessions.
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
    const isAdmin = user.role === "admin";

    const sessions = isAdmin
      ? await getAllSessions(type)
      : await getUserSessions(user._id.toString(), type);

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
      creator: "creator" in session ? session.creator : undefined,
    }));

    return ApiResponse.success({ meets: publicSessions });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch sessions");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, dashboardAccessMiddleware],
  listMeetsHandler,
);
