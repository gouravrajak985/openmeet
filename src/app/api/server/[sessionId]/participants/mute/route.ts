import { moderateParticipant } from "@/server/services/livekit/moderate-participant";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";

export async function muteHandler(request: AuthenticatedRequest) {
  return moderateParticipant(request, "mute");
}
export const POST = runMiddlewares([requestIdMiddleware, ipRateLimitMiddleware], muteHandler);
