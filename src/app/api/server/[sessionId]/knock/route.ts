import { z } from "zod";
import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { validateBodyMiddleware } from "@/server/middleware/validate-body-middleware";
import { serverApiMiddleware } from "@/server/middleware/server-api-middleware";
import { getMeeting, knock } from "@/server/services/meet/waiting-room.services";

const schema = z.object({ name: z.string().min(1, "Name is required").max(60, "Name too long") });

// POST /api/server/[sessionId]/knock — someone who opened a locked meeting's link asks to join.
// Returns a knock token that only this page holds, for polling and cancelling.
async function handler(request: AuthenticatedRequest) {
  try {
    // /api/server/[sessionId]/...: the room id is the fourth path segment.
    const segments = request.nextUrl.pathname.split("/");
    const roomId = segments[3] || "";
    const { name } = request.validatedBody as z.infer<typeof schema>;
    const room = await getMeeting(roomId);
    return ApiResponse.success(await knock(room, name));
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to ask to join");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, serverApiMiddleware, validateBodyMiddleware(schema)],
  handler,
);
