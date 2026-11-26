import { z } from "zod";
import { ApiResponse } from "@/server/utils/api-helper";
import { requireRoomAdmin } from "@/server/services/livekit/room-admin";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { validateBodyMiddleware } from "@/server/middleware/validate-body-middleware";
import { endSessionSchema } from "@/server/validator/server.validator";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import { endSession, toPublicMeetDetails } from "@/server/services/server/server.services";

export async function endMeetHandler(request: AuthenticatedRequest) {
  try {
    const { roomId, token } = request.validatedBody as z.infer<typeof endSessionSchema>;
    await requireRoomAdmin(token, roomId, "Only the host or co-host can end the meeting");
    const updatedMeet = await endSession({ roomId });
    return ApiResponse.success({ meet: toPublicMeetDetails(updatedMeet) });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to end meeting");
  }
}

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, validateBodyMiddleware(endSessionSchema)],
  endMeetHandler,
);
