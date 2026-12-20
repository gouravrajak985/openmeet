import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { admitKnock, requireMeetingAdmin } from "@/server/services/meet/waiting-room.services";

// POST /api/server/[sessionId]/waiting-room/[knockId]/admit — hosts and co-hosts: answer one knock.
async function handler(request: AuthenticatedRequest) {
  try {
    // /api/server/[sessionId]/...: the room id is the fourth path segment.
    const segments = request.nextUrl.pathname.split("/");
    const roomId = segments[3] || "";
    const knockId = segments[5] || "";
    const room = await requireMeetingAdmin(roomId, request.headers.get("authorization"));
    return ApiResponse.success(await admitKnock(room, knockId));
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to answer the request to join");
  }
}

export const POST = runMiddlewares([requestIdMiddleware, ipRateLimitMiddleware], handler);
