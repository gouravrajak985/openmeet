import { NextResponse } from "next/server";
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
import { RegistrationStatus } from "@/server/models/webinar-registration";
import { generateToken } from "@/server/services/livekit/generate-token";
import { toPublicMeetDetails } from "@/server/services/server/server.services";
import { IParticipant, ParticipantRole } from "@/types/roles";
import { ConferenceRoomType, JoinType, StatusType } from "@/server/types/conferenceroom.types";

function getWebinarIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/webinar/[webinarId]/get-token — webinarId is third-to-last
  return segments[segments.length - 2] || null;
}

/**
 * POST /api/webinar/[webinarId]/get-token
 * Get a LiveKit token for a registered webinar.
 * Requires user authentication and approved registration (or host status).
 */
async function getTokenHandler(request: UserAuthenticatedRequest): Promise<Response> {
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
      throw new ApiError("Use the standard token endpoint for anonymous webinars", 400);
    }

    // Check if webinar has ended
    if (webinar.status === StatusType.Ended) {
      throw new ApiError("This webinar has already ended", 400);
    }

    const userId = user._id.toString();
    const isHost = webinar.createdBy === userId;

    // If user is the host, generate host token
    if (isHost) {
      const participant: IParticipant = {
        name: user.name,
        role: ParticipantRole.HOST,
        email: user.email,
      };

      const token = await generateToken({
        roomId: webinarId,
        participant,
        room: webinar, // already loaded above
      });

      if (!token) {
        throw new ApiError("Failed to generate token", 500);
      }

      return ApiResponse.success({
        token,
        meet: toPublicMeetDetails(webinar),
        meetStatus: webinar.status,
        isHost: true,
        roomAdmin: true,
      });
    }

    // For non-hosts, check registration status
    const registration = await WebinarRegistrationDao.getRegistrationByUser(webinarId, userId);

    if (!registration) {
      return NextResponse.json(
        {
          success: false,
          message: "You must register for this webinar before joining",
          requiresRegistration: true,
          data: null,
        },
        { status: 403 },
      );
    }

    if (registration.status === RegistrationStatus.Pending) {
      return NextResponse.json(
        {
          success: false,
          message: "Your registration is pending approval from the host",
          status: "pending",
          data: null,
        },
        { status: 403 },
      );
    }

    if (registration.status === RegistrationStatus.Rejected) {
      return NextResponse.json(
        {
          success: false,
          message: "Your registration was not approved",
          status: "rejected",
          data: null,
        },
        { status: 403 },
      );
    }

    // Registration is approved - generate participant token
    const participant: IParticipant = {
      name: registration.name,
      role: ParticipantRole.PARTICIPANT,
      email: registration.email ?? undefined,
    };

    const token = await generateToken({
      roomId: webinarId,
      participant,
      room: webinar, // already loaded above
    });

    if (!token) {
      throw new ApiError("Failed to generate token", 500);
    }

    return ApiResponse.success({
      token,
      meet: toPublicMeetDetails(webinar),
      meetStatus: webinar.status,
      isHost: false,
      roomAdmin: false,
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to get token");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  getTokenHandler,
);
