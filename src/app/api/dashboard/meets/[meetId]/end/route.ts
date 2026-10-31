import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { endSession } from "@/server/services/server/server.services";
import { ConferenceRoomType, StatusType } from "@/server/types/conferenceroom.types";

function getMeetIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/dashboard/meets/[meetId]/end — meetId is second-to-last
  return segments[segments.length - 2] || null;
}

/**
 * POST /api/dashboard/meets/[meetId]/end
 * Ends an active meet
 */
async function endMeetHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      return ApiResponse.failure("Unauthorized", 401);
    }

    const meetId = getMeetIdFromPath(request);
    if (!meetId) {
      throw new ApiError("Meet ID is required", 400);
    }

    // Find by roomId or roomCode - must be owned by user
    const meet = await ConferenceRoomDao.getConferenceRoom({
      $or: [{ roomId: meetId }, { roomCode: meetId }],
      type: ConferenceRoomType.Meeting,
      createdBy: user._id.toString(),
    } as any);

    if (!meet) {
      throw new ApiError("Meet not found", 404);
    }

    if (meet.status === StatusType.Ended) {
      return ApiResponse.success({ message: "Meet already ended" });
    }

    // End the meeting
    await endSession({ roomId: meet.roomId });

    return ApiResponse.success({ message: "Meet ended successfully" });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to end meet");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware],
  endMeetHandler,
);
