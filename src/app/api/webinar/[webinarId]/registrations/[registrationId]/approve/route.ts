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
import { ConferenceRoomType, JoinType } from "@/server/types/conferenceroom.types";

function getPathParams(request: UserAuthenticatedRequest): {
  webinarId: string | null;
  registrationId: string | null;
} {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/webinar/[webinarId]/registrations/[registrationId]/approve
  const approveIndex = segments.indexOf("approve");
  if (approveIndex === -1) {
    return { webinarId: null, registrationId: null };
  }
  return {
    webinarId: segments[approveIndex - 3] || null,
    registrationId: segments[approveIndex - 1] || null,
  };
}

/**
 * POST /api/webinar/[webinarId]/registrations/[registrationId]/approve
 * Approve a registration. Host only.
 */
async function approveRegistrationHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized: Please sign in", 401);
    }

    const { webinarId, registrationId } = getPathParams(request);
    if (!webinarId || !registrationId) {
      throw new ApiError("Webinar ID and Registration ID are required", 400);
    }

    // Get webinar details
    const webinar = await ConferenceRoomDao.getConferenceRoom({ roomId: webinarId });
    if (!webinar) {
      throw new ApiError("Webinar not found", 404);
    }

    // Verify user is the host
    if (!(await isWebinarAdminUser(webinar, user))) {
      throw new ApiError("Only the webinar host or a co-host can approve registrations", 403);
    }

    // Verify it's a webinar with registered join type
    if (webinar.type !== ConferenceRoomType.Webinar || webinar.joinType !== JoinType.Registered) {
      throw new ApiError("This webinar does not require registration approval", 400);
    }

    // Get the registration
    const registration = await WebinarRegistrationDao.getRegistrationById(registrationId);
    if (!registration) {
      throw new ApiError("Registration not found", 404);
    }

    // Verify registration belongs to this webinar
    if (registration.webinarId !== webinarId) {
      throw new ApiError("Registration does not belong to this webinar", 400);
    }

    // Approve the registration
    const updatedRegistration = await WebinarRegistrationDao.approveRegistration(
      registrationId,
      user._id.toString(),
    );

    if (!updatedRegistration) {
      throw new ApiError("Failed to approve registration", 500);
    }

    return ApiResponse.success(
      {
        id: updatedRegistration._id.toString(),
        status: updatedRegistration.status,
        name: updatedRegistration.name,
        email: updatedRegistration.email,
        approvedAt: updatedRegistration.approvedAt,
      },
      "Registration approved successfully",
    );
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to approve registration");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  approveRegistrationHandler,
);
