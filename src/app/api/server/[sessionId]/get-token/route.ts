import { z } from "zod";
import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { validateBodyMiddleware } from "@/server/middleware/validate-body-middleware";
import { serverApiMiddleware } from "@/server/middleware/server-api-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { getSessionDetails, toPublicMeetDetails } from "@/server/services/server/server.services";
import { generateToken } from "@/server/services/livekit/generate-token";
import { IParticipant, ParticipantRole } from "@/types/roles";
import { ConferenceRoomType, StatusType } from "@/server/types/conferenceroom.types";

const getTokenSchema = z.object({
  name: z.string().min(1, "Name is required").max(100, "Name too long"),
});

function getRoomIdFromPath(request: AuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/server/[sessionId]/get-token — sessionId is second-to-last.
  return segments[segments.length - 2] || null;
}

/**
 * POST /api/server/[sessionId]/get-token
 * Called by participants joining a meet (type=meet) to get a participant token.
 * No prior token required - just provide a name.
 * Only works for meet type sessions, not webinars.
 */
async function getTokenHandler(request: AuthenticatedRequest): Promise<Response> {
  try {
    const roomId = getRoomIdFromPath(request);
    if (!roomId) {
      throw new ApiError("Room ID is required", 400);
    }

    const { name } = request.validatedBody as z.infer<typeof getTokenSchema>;

    // Get session details
    const session = await getSessionDetails({ roomId });

    // Only allow for meet type sessions
    if (session.type !== ConferenceRoomType.Meeting) {
      throw new ApiError("This endpoint is only for meet type sessions", 400);
    }

    // Check if meeting has ended
    if (session.status === StatusType.Ended) {
      throw new ApiError("This meeting has already ended", 400);
    }

    // Generate participant token
    const participant: IParticipant = {
      name: name.trim(),
      role: ParticipantRole.PARTICIPANT,
    };

    const token = await generateToken({
      roomId,
      participant,
    });

    if (!token) {
      throw new ApiError("Failed to generate token", 500);
    }

    return ApiResponse.success({
      token,
      meet: toPublicMeetDetails(session),
      meetStatus: session.status,
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to get token");
  }
}

export const POST = runMiddlewares(
  [
    requestIdMiddleware,
    ipRateLimitMiddleware,
    serverApiMiddleware,
    validateBodyMiddleware(getTokenSchema),
  ],
  getTokenHandler,
);
