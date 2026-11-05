import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { isWebinarAdminUser } from "@/server/services/livekit/room-admin";
import { WebinarRegistrationDao } from "@/server/dao/webinar-registration-dao";
import { RegistrationStatus } from "@/server/models/webinar-registration";
import { ConferenceRoomType, JoinType } from "@/server/types/conferenceroom.types";

function getWebinarIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/webinar/[webinarId]/registrations — webinarId is third-to-last
  return segments[segments.length - 2] || null;
}

/**
 * GET /api/webinar/[webinarId]/registrations
 * Get all registrations for a webinar. Host only.
 * Query params: status (optional) - filter by status
 */
async function getRegistrationsHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized: Please sign in", 401);
    }

    const webinarId = getWebinarIdFromPath(request);
    if (!webinarId) {
      throw new ApiError("Webinar ID is required", 400);
    }

    // Get webinar details
    const webinar = await ConferenceRoomDao.getConferenceRoom({ roomId: webinarId });
    if (!webinar) {
      throw new ApiError("Webinar not found", 404);
    }

    // Verify user is the host
    if (!(await isWebinarAdminUser(webinar, user))) {
      throw new ApiError("Only the webinar host or a co-host can view registrations", 403);
    }

    // Verify it's a webinar with registered join type
    if (webinar.type !== ConferenceRoomType.Webinar) {
      throw new ApiError("This is not a webinar", 400);
    }

    if (webinar.joinType !== JoinType.Registered) {
      throw new ApiError("This webinar does not require registration", 400);
    }

    // Get status filter from query params
    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status");
    const status = statusParam as RegistrationStatus | undefined;

    // Validate status if provided
    if (status && !Object.values(RegistrationStatus).includes(status)) {
      throw new ApiError("Invalid status filter", 400);
    }

    // Get registrations
    const registrations = await WebinarRegistrationDao.getWebinarRegistrations(webinarId, status);

    // Get stats
    const stats = await WebinarRegistrationDao.getRegistrationStats(webinarId);

    return ApiResponse.success({
      registrations: registrations.map((reg) => ({
        id: reg._id.toString(),
        userId: reg.userId,
        name: reg.name,
        email: reg.email,
        phone: reg.phone,
        status: reg.status,
        registeredAt: reg.registeredAt,
        approvedAt: reg.approvedAt,
        approvedBy: reg.approvedBy,
        rejectedAt: reg.rejectedAt,
        rejectedBy: reg.rejectedBy,
      })),
      stats,
      webinar: {
        roomId: webinar.roomId,
        roomCode: webinar.roomCode,
        status: webinar.status,
        registrationMethod: webinar.registrationMethod,
      },
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to get registrations");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  getRegistrationsHandler,
);
