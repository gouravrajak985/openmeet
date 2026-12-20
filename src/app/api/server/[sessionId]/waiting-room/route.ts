import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { listWaiting, requireMeetingAdmin } from "@/server/services/meet/waiting-room.services";

// GET /api/server/[sessionId]/waiting-room — hosts and co-hosts: whether the meeting is locked and who waits.
async function handler(request: AuthenticatedRequest) {
  try {
    // /api/server/[sessionId]/...: the room id is the fourth path segment.
    const segments = request.nextUrl.pathname.split("/");
    const roomId = segments[3] || "";
    const room = await requireMeetingAdmin(roomId, request.headers.get("authorization"));
    return ApiResponse.success({ locked: room.locked === true, waiting: await listWaiting(room) });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to load the waiting room");
  }
}

export const GET = runMiddlewares([requestIdMiddleware, ipRateLimitMiddleware], handler);
