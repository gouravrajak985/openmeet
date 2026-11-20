import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { dashboardAccessMiddleware } from "@/server/middleware/dashboard-access-middleware";
import { createSession } from "@/server/services/meet/meet.services";
import { generateToken } from "@/server/services/livekit/generate-token";
import { IParticipant, ParticipantRole } from "@/types/roles";
import { config } from "@/server/utils/config";
import { ConferenceRoomType } from "@/server/types/conferenceroom.types";

/**
 * POST /api/dashboard/meets/create
 * Creates a new meet or webinar for the authenticated dashboard user.
 * Requires user authentication (Google OAuth) and sufficient coins.
 *
 * Body: { type?: "meet" | "webinar", joinType?: "anonymous" | "registered" }
 */
async function createMeetHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      throw new ApiError("User not found", 401);
    }

    const body = await request.json().catch(() => ({}));
    const sessionType = body.type === "webinar" ? "webinar" : "meet";
    const joinType =
      body.joinType === "anonymous"
        ? "anonymous"
        : body.joinType === "registered"
          ? "registered"
          : undefined;
    const registrationMethod =
      body.registrationMethod === "google"
        ? "google"
        : body.registrationMethod === "phone"
          ? "phone"
          : body.registrationMethod === "either"
            ? "either"
            : undefined;

    // Create the session (this checks coins and deducts them)
    const { sessionCode, roomId, type } = await createSession({
      userId: user._id.toString(),
      type: sessionType,
      joinType,
      registrationMethod,
    });

    // Generate host token for the creator
    const participant: IParticipant = {
      name: user.name,
      role: ParticipantRole.HOST,
      email: user.email,
    };

    const token = await generateToken({
      roomId,
      participant,
    });

    if (!token) {
      throw new ApiError("Failed to generate token", 500);
    }

    // Build URLs
    const startUrl = `${config.NEXT_PUBLIC_API_URL}/meet/${roomId}#token=${encodeURIComponent(token)}`;
    const joinUrl = `${config.NEXT_PUBLIC_API_URL}/meet/${roomId}`;

    const typeLabel = type === ConferenceRoomType.Webinar ? "Webinar" : "Meet";

    return ApiResponse.success(
      {
        meetCode: sessionCode,
        roomId,
        type,
        startUrl,
        joinUrl,
      },
      `${typeLabel} created successfully`,
    );
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to create session");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, dashboardAccessMiddleware],
  createMeetHandler,
);
