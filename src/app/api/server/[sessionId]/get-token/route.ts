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
import { ConferenceRoomType, JoinType, StatusType } from "@/server/types/conferenceroom.types";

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
 * Called by participants joining a session to get a participant token.
 * No prior token required - just provide a name.
 *
 * Works for:
 * - Meet type sessions: participants get full permissions (can publish audio/video)
 * - Webinar type with anonymous joinType: participants get viewer permissions (no publish)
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

    // Allow meet type OR webinar with anonymous join
    const isMeet = session.type === ConferenceRoomType.Meeting;
    const isWebinarAnonymous =
      session.type === ConferenceRoomType.Webinar && session.joinType === JoinType.Anonymous;

    if (!isMeet && !isWebinarAnonymous) {
      throw new ApiError(
        "This endpoint is only for meet sessions or webinars with anonymous join",
        400,
      );
    }

    // Check if session has ended
    if (session.status === StatusType.Ended) {
      throw new ApiError("This session has already ended", 400);
    }

    // A locked meeting: people who open the link ask to join (POST .../knock) and a host lets them in.
    if (isMeet && session.locked) {
      return ApiResponse.success(
        { waitingRoom: true, meet: toPublicMeetDetails(session), meetStatus: session.status },
        "This meeting is locked. Ask to join and wait for the host.",
      );
    }

    // Generate participant token
    // For meet: PARTICIPANT role with full publish permissions
    // For webinar: PARTICIPANT role but generateToken will restrict publish based on room type
    const participant: IParticipant = {
      name: name.trim(),
      role: ParticipantRole.PARTICIPANT,
    };

    const token = await generateToken({
      roomId,
      participant,
      room: session, // already loaded above; saves a second DB read per join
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
