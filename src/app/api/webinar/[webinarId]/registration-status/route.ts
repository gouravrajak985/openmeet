import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { WebinarRegistrationDao } from "@/server/dao/webinar-registration-dao";
import { ConferenceRoomType, JoinType } from "@/server/types/conferenceroom.types";

function getWebinarIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/webinar/[webinarId]/registration-status — webinarId is third-to-last
  return segments[segments.length - 2] || null;
}

/**
 * GET /api/webinar/[webinarId]/registration-status
 * Get the current user's registration status for a webinar.
 * Requires user authentication.
 */
async function getRegistrationStatusHandler(request: UserAuthenticatedRequest): Promise<Response> {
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

    // Verify it's a webinar with registered join type
    if (webinar.type !== ConferenceRoomType.Webinar) {
      throw new ApiError("This is not a webinar", 400);
    }

    if (webinar.joinType !== JoinType.Registered) {
      throw new ApiError("This webinar does not require registration", 400);
    }

    // Check if user is the host (webinar creator)
    const isHost = webinar.createdBy === user._id.toString();

    // Get user's registration
    const registration = await WebinarRegistrationDao.getRegistrationByUser(
      webinarId,
      user._id.toString(),
    );

    if (!registration) {
      return ApiResponse.success({
        registered: false,
        isHost,
        webinar: {
          roomId: webinar.roomId,
          status: webinar.status,
        },
      });
    }

    return ApiResponse.success({
      registered: true,
      isHost,
      registration: {
        id: registration._id.toString(),
        status: registration.status,
        name: registration.name,
        email: registration.email,
        registeredAt: registration.registeredAt,
        approvedAt: registration.approvedAt,
      },
      webinar: {
        roomId: webinar.roomId,
        status: webinar.status,
      },
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to get registration status");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  getRegistrationStatusHandler,
);
