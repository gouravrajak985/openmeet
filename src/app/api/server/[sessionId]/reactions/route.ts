import { z } from "zod";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { createRoomSettingHandler } from "@/server/services/livekit/room-settings";

/** Host or co-host turns participant and panelist reactions on or off. */
export const reactionsHandler = createRoomSettingHandler({
  schema: z.object({ reactionsEnabled: z.boolean() }).strict(),
  rateLimitKey: "reactions",
  forbidden: "Only the host or co-host can change reactions",
  invalid: "A boolean reactionsEnabled field is required",
  tooMany: "Too many reaction setting changes",
  failed: "Failed to change reactions setting",
});

export const POST = runMiddlewares([requestIdMiddleware, ipRateLimitMiddleware], reactionsHandler);
