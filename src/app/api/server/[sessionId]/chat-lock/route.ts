import { z } from "zod";
import { RoomServiceClient } from "livekit-server-sdk";
import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { config } from "@/server/utils/config";
import { getStore } from "@/server/utils/store";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { StatusType } from "@/server/types/conferenceroom.types";
import { requireRoomAdmin } from "@/server/services/livekit/room-admin";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { AuthenticatedRequest } from "@/server/types/auth.types";

const schema = z.object({ chatEnabled: z.boolean() }).strict();

export async function chatLockHandler(request: AuthenticatedRequest) {
  try {
    const roomId = request.nextUrl.pathname.split("/")[3] || "";
    const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw new ApiError("Room token required", 401);
    const verified = await requireRoomAdmin(
      token,
      roomId,
      "Only the host or co-host can change chat settings",
    );
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError("A boolean chatEnabled field is required", 400);
    const meeting = await ConferenceRoomDao.getConferenceRoom({ roomId });
    if (!meeting || meeting.status !== StatusType.Active)
      throw new ApiError("Meeting is not active", 409);
    const limit = await getStore().checkRateLimit(
      `chat-lock:${roomId}:${verified.identity}`,
      20,
      60,
    );
    if (!limit.allowed) throw new ApiError("Too many chat changes", 429);
    const service = new RoomServiceClient(
      config.LIVEKIT_URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:"),
      config.LIVEKIT_API_KEY,
      config.LIVEKIT_API_SECRET,
      { requestTimeout: 10 },
    );
    await service.getParticipant(roomId, verified.identity);
    const [room] = await service.listRooms([roomId]);
    if (!room) throw new ApiError("Live room not found", 404);
    // Preserve other room settings. Never replace unreadable metadata.
    let metadata: Record<string, unknown> = {};
    if (room.metadata) {
      try {
        metadata = JSON.parse(room.metadata);
        if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) throw new Error();
      } catch {
        throw new ApiError("Room metadata is invalid; chat setting was not changed", 409);
      }
    }
    await service.updateRoomMetadata(
      roomId,
      JSON.stringify({
        ...metadata,
        chatEnabled: parsed.data.chatEnabled,
      }),
    );
    return ApiResponse.success(parsed.data);
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to change chat setting");
  }
}

export const POST = runMiddlewares([requestIdMiddleware, ipRateLimitMiddleware], chatLockHandler);
