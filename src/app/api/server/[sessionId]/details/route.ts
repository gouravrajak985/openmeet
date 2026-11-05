import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { verifyRoomToken } from "@/server/services/livekit/verify-room-token";
import { getSessionDetails, toPublicMeetDetails } from "@/server/services/server/server.services";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { ConferenceRoomType, JoinType } from "@/server/types/conferenceroom.types";

function getRoomIdFromPath(request: AuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/server/[sessionId]/details — sessionId is second-to-last.
  return segments[segments.length - 2] || null;
}

/**
 * GET /api/server/[sessionId]/details
 * Returns the public meeting details.
 *
 * For webinar type with registered join: Requires a valid LiveKit room token.
 * For webinar type with anonymous join: No token required (like meet type).
 * For meet type: No token required (participants can view basic details).
 */
export async function getDetailsHandler(request: AuthenticatedRequest): Promise<Response> {
  try {
    const roomId = getRoomIdFromPath(request);
    if (!roomId) {
      throw new ApiError("Room ID is required", 400);
    }

    const session = await getSessionDetails({ roomId });

    // For meet type OR webinar with anonymous join, allow unauthenticated access
    const isMeet = session.type === ConferenceRoomType.Meeting;
    const isWebinarAnonymous =
      session.type === ConferenceRoomType.Webinar && session.joinType === JoinType.Anonymous;
    const isWebinarRegistered =
      session.type === ConferenceRoomType.Webinar && session.joinType === JoinType.Registered;

    if (isMeet || isWebinarAnonymous) {
      return ApiResponse.success(toPublicMeetDetails(session));
    }

    // For webinar type with registered join, return basic info without auth
    // so frontend knows to show login/registration flow
    if (isWebinarRegistered) {
      const authHeader = request.headers.get("authorization") || "";
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";

      // If no token, return basic info (type, joinType, status) for registration flow
      if (!token) {
        return ApiResponse.success({
          roomId: session.roomId,
          roomCode: session.roomCode,
          status: session.status,
          type: session.type,
          joinType: session.joinType,
          // Lets the page show the right gate (Google, phone OTP, or a choice)
          // before asking anyone to sign in.
          registrationMethod: session.registrationMethod ?? null,
          requiresRegistration: true,
        });
      }

      // With token, verify and return full details
      await verifyRoomToken(token, roomId);
      return ApiResponse.success(toPublicMeetDetails(session));
    }

    // Fallback for any other case
    throw new ApiError("Unauthorized: room token is required", 401);
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to fetch session details");
  }
}

export const GET = runMiddlewares([requestIdMiddleware, ipRateLimitMiddleware], getDetailsHandler);
