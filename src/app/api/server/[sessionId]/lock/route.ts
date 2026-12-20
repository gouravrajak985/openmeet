import { z } from "zod";
import { ApiError } from "@/server/utils/api-helper";
import { ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";
import {
  requireMeetingAdmin,
  setMeetingLocked,
} from "@/server/services/meet/waiting-room.services";

const schema = z.object({ locked: z.boolean() }).strict();

// POST /api/server/[sessionId]/lock — hosts and co-hosts: lock the meeting (newcomers wait) or open it.
async function handler(request: AuthenticatedRequest) {
  try {
    // /api/server/[sessionId]/...: the room id is the fourth path segment.
    const segments = request.nextUrl.pathname.split("/");
    const roomId = segments[3] || "";
    const room = await requireMeetingAdmin(roomId, request.headers.get("authorization"));
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError("A boolean locked field is required", 400);
    const updated = await setMeetingLocked(room, parsed.data.locked);
    return ApiResponse.success({ locked: updated.locked === true });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to change the meeting lock");
  }
}

export const POST = runMiddlewares([requestIdMiddleware, ipRateLimitMiddleware], handler);
