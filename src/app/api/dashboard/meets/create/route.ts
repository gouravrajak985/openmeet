import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { createMeet } from "@/server/services/meet/meet.services";
import { generateToken } from "@/server/services/livekit/generate-token";
import { IParticipant, ParticipantRole } from "@/types/roles";
import { config } from "@/server/utils/config";

/**
 * POST /api/dashboard/meets/create
 * Creates a new meet for the authenticated dashboard user.
 * Requires user authentication (Google OAuth) and sufficient coins.
 */
async function createMeetHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      throw new ApiError("User not found", 401);
    }

    // Create the meet (this checks coins and deducts them)
    const { meetCode, roomId } = await createMeet({ userId: user._id.toString() });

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

    return ApiResponse.success(
      {
        meetCode,
        roomId,
        startUrl,
        joinUrl,
      },
      "Meet created successfully",
    );
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to create meet");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  createMeetHandler,
);
