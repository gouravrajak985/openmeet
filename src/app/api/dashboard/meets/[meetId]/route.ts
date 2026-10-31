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
import { ConferenceRoomType, StatusType } from "@/server/types/conferenceroom.types";
import { generateToken } from "@/server/services/livekit/generate-token";
import { IParticipant, ParticipantRole } from "@/types/roles";

function getMeetIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/dashboard/meets/[meetId] — meetId is last
  return segments[segments.length - 1] || null;
}

/**
 * GET /api/dashboard/meets/[meetId]
 * Returns details of a specific meet
 */
async function getMeetHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized", 401);
    }

    const meetId = getMeetIdFromPath(request);
    if (!meetId) {
      throw new ApiError("Meet ID is required", 400);
    }

    // Find by roomId or roomCode
    const meet = await ConferenceRoomDao.getConferenceRoom({
      $or: [{ roomId: meetId }, { roomCode: meetId }],
      type: ConferenceRoomType.Meeting,
      createdBy: user._id.toString(),
    } as any);

    if (!meet) {
      throw new ApiError("Meet not found", 404);
    }

    const baseUrl = config.NEXT_PUBLIC_API_URL;

    // Generate host token if meet is not ended
    let startUrl = `${baseUrl}/meet/${meet.roomId}`;
    if (meet.status !== StatusType.Ended) {
      const participant: IParticipant = {
        name: user.name,
        role: ParticipantRole.HOST,
        email: user.email,
      };
      const token = await generateToken({
        roomId: meet.roomId,
        participant,
      });
      if (token) {
        startUrl = `${baseUrl}/meet/${meet.roomId}#token=${encodeURIComponent(token)}`;
      }
    }

    return ApiResponse.success({
      meetCode: meet.roomCode,
      roomId: meet.roomId,
      status: meet.status,
      startUrl,
      joinUrl: `${baseUrl}/meet/${meet.roomId}`,
      createdAt: meet.createdAt,
      startedAt: meet.startedAt,
      endedAt: meet.endedAt,
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch meet details");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  getMeetHandler,
);
