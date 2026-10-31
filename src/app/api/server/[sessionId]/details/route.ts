import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { verifyRoomToken } from "@/server/services/livekit/verify-room-token";
import { getSessionDetails, toPublicMeetDetails } from "@/server/services/server/server.services";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { ConferenceRoomType } from "@/server/types/conferenceroom.types";

function getRoomIdFromPath(request: AuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/server/[sessionId]/details — sessionId is second-to-last.
  return segments[segments.length - 2] || null;
}

/**
 * GET /api/server/[sessionId]/details
 * Returns the public meeting details.
 *
 * For webinar type: Requires a valid LiveKit room token in Authorization header.
 * For meet type: No token required (participants can view basic details).
 */
export async function getDetailsHandler(request: AuthenticatedRequest): Promise<Response> {
  try {
    const roomId = getRoomIdFromPath(request);
    if (!roomId) {
      throw new ApiError("Room ID is required", 400);
    }

    const meet = await getSessionDetails({ roomId });

    // For meet type, allow unauthenticated access to basic details
    if (meet.type === ConferenceRoomType.Meeting) {
      return ApiResponse.success(toPublicMeetDetails(meet));
    }

    // For webinar type, require token authentication
    const authHeader = request.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) {
      throw new ApiError("Unauthorized: room token is required", 401);
    }
    // Throws 401 on an invalid/expired token or a token for another room.
    await verifyRoomToken(token, roomId);

    return ApiResponse.success(toPublicMeetDetails(meet));
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch meeting details");
  }
}

export const GET = runMiddlewares([requestIdMiddleware, ipRateLimitMiddleware], getDetailsHandler);
