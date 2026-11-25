import type { z } from "zod";
import { RoomServiceClient } from "livekit-server-sdk";
import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { config } from "@/server/utils/config";
import { getStore } from "@/server/utils/store";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { StatusType } from "@/server/types/conferenceroom.types";
import { requireRoomAdmin } from "@/server/services/livekit/room-admin";
import { AuthenticatedRequest } from "@/server/types/auth.types";

interface RoomSettingOptions<T extends Record<string, unknown>> {
  /** Strict request-body schema; the parsed body is merged into room metadata. */
  schema: z.ZodType<T>;
  /** Rate-limit bucket name (per room and caller). */
  rateLimitKey: string;
  forbidden: string;
  invalid: string;
  tooMany: string;
  failed: string;
}

/**
 * Builds a host/co-host route that saves one room setting in LiveKit room
 * metadata, the same way chat lock and slow mode do: caller's saved role is
 * checked, the meeting must be active, changes are rate limited, and other
 * metadata fields are kept. Unreadable metadata is never overwritten.
 */
export function createRoomSettingHandler<T extends Record<string, unknown>>(
  options: RoomSettingOptions<T>,
) {
  return async function roomSettingHandler(request: AuthenticatedRequest) {
    try {
      const roomId = request.nextUrl.pathname.split("/")[3] || "";
      const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
      if (!token) throw new ApiError("Room token required", 401);
      const verified = await requireRoomAdmin(token, roomId, options.forbidden);
      const parsed = options.schema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) throw new ApiError(options.invalid, 400);
      const meeting = await ConferenceRoomDao.getConferenceRoom({ roomId });
      if (!meeting || meeting.status !== StatusType.Active)
        throw new ApiError("Meeting is not active", 409);
      const limit = await getStore().checkRateLimit(
        `${options.rateLimitKey}:${roomId}:${verified.identity}`,
        20,
        60,
      );
      if (!limit.allowed) throw new ApiError(options.tooMany, 429);
      const service = new RoomServiceClient(
        config.LIVEKIT_URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:"),
        config.LIVEKIT_API_KEY,
        config.LIVEKIT_API_SECRET,
        { requestTimeout: 10 },
      );
      await service.getParticipant(roomId, verified.identity);
      const [room] = await service.listRooms([roomId]);
      if (!room) throw new ApiError("Live room not found", 404);
      let metadata: Record<string, unknown> = {};
      if (room.metadata) {
        try {
          metadata = JSON.parse(room.metadata);
          if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
            throw new Error();
        } catch {
          throw new ApiError("Room metadata is invalid; the setting was not changed", 409);
        }
      }
      await service.updateRoomMetadata(roomId, JSON.stringify({ ...metadata, ...parsed.data }));
      return ApiResponse.success(parsed.data);
    } catch (error) {
      return ApiResponse.fromError(error, options.failed);
    }
  };
}
