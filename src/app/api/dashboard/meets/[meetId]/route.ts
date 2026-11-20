import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { config } from "@/server/utils/config";
import { StatusType } from "@/server/types/conferenceroom.types";
import { generateToken } from "@/server/services/livekit/generate-token";
import { IParticipant, ParticipantRole } from "@/types/roles";

function getMeetIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/dashboard/meets/[meetId] — meetId is last
  return segments[segments.length - 1] || null;
}

/**
 * GET /api/dashboard/meets/[meetId]
 * Returns details of a specific session (meet or webinar)
 */
async function getMeetHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized", 401);
    }

    const meetId = getMeetIdFromPath(request);
    if (!meetId) {
      throw new ApiError("Session ID is required", 400);
    }

    // Find by roomId or roomCode (both meet and webinar types)
    const session = await ConferenceRoomDao.getConferenceRoom(
      {
        $or: [{ roomId: meetId }, { roomCode: meetId }],
        createdBy: user._id.toString(),
      } as Parameters<typeof ConferenceRoomDao.getConferenceRoom>[0],
      undefined,
      { withTimestamps: true },
    );

    if (!session) {
      throw new ApiError("Session not found", 404);
    }

    const baseUrl = config.NEXT_PUBLIC_API_URL;

    // Generate host token if session is not ended
    let startUrl = `${baseUrl}/meet/${session.roomId}`;
    if (session.status !== StatusType.Ended) {
      const participant: IParticipant = {
        name: user.name,
        role: ParticipantRole.HOST,
        email: user.email,
      };
      const token = await generateToken({
        roomId: session.roomId,
        participant,
      });
      if (token) {
        startUrl = `${baseUrl}/meet/${session.roomId}#token=${encodeURIComponent(token)}`;
      }
    }

    return ApiResponse.success({
      meetCode: session.roomCode,
      roomId: session.roomId,
      type: session.type,
      joinType: session.joinType || null,
      registrationMethod: session.registrationMethod || null,
      status: session.status,
      startUrl,
      joinUrl: `${baseUrl}/meet/${session.roomId}`,
      createdAt: session.createdAt,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch session details");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  getMeetHandler,
);
