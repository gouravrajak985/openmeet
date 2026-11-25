import { z } from "zod";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { createRoomSettingHandler } from "@/server/services/livekit/room-settings";

/** Host or co-host sets who participants' and panelists' messages go to. */
export const chatAudienceHandler = createRoomSettingHandler({
  schema: z.object({ chatAudience: z.enum(["everyone", "host"]) }).strict(),
  rateLimitKey: "chat-audience",
  forbidden: "Only the host or co-host can change chat settings",
  invalid: 'chatAudience must be "everyone" or "host"',
  tooMany: "Too many chat changes",
  failed: "Failed to change chat setting",
});

export const POST = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware],
  chatAudienceHandler,
);
