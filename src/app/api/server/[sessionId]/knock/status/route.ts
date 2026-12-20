import { z } from "zod";
import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { validateBodyMiddleware } from "@/server/middleware/validate-body-middleware";
import { serverApiMiddleware } from "@/server/middleware/server-api-middleware";
import { pollKnock, getMeeting } from "@/server/services/meet/waiting-room.services";

const schema = z.object({ knockToken: z.string().min(16).max(100) });

// POST /api/server/[sessionId]/knock/status — Poll for the host's answer (also keeps the knock alive).
async function handler(request: AuthenticatedRequest) {
  try {
    // /api/server/[sessionId]/...: the room id is the fourth path segment.
    const segments = request.nextUrl.pathname.split("/");
    const roomId = segments[3] || "";
    const { knockToken } = request.validatedBody as z.infer<typeof schema>;
    const room = await getMeeting(roomId);
    return ApiResponse.success(await pollKnock(room, knockToken));
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to check the request to join");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, serverApiMiddleware, validateBodyMiddleware(schema)],
  handler,
);
