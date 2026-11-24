import { z } from "zod";
import { RoomServiceClient } from "livekit-server-sdk";
import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { config } from "@/server/utils/config";
import { dbConnect } from "@/server/utils/db-connect";
import { getStore, REDIS_KEY_PREFIX } from "@/server/utils/store";
import { logger } from "@/server/utils/logger";
import { RoomMember } from "@/server/models/room-member";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { StatusType } from "@/server/types/conferenceroom.types";
import { ParticipantRole } from "@/types/roles";
import { isAdminRole } from "@/server/services/livekit/participant-grants";
import { requireRoomAdmin } from "@/server/services/livekit/room-admin";
import { AuthenticatedRequest } from "@/server/types/auth.types";

// Mute and remove, done by the server for the caller. The browser used to call
// LiveKit with the caller's own join token, which only works when that token
// carries the admin grant (the host's start token). A participant promoted to
// co-host during the meeting keeps their participant token, so their mute and
// remove failed. Here the caller is authorized by their current role in the
// database, the same as panel/microphone/co-host changes.

const identity = z.string().min(1).max(256);
const schemas = {
  remove: z.object({ identity }).strict(),
  mute: z.object({ identity, trackSid: z.string().min(1).max(256) }).strict(),
};

export async function moderateParticipant(request: AuthenticatedRequest, kind: "remove" | "mute") {
  let actor = "";
  let target = "";
  let roomId = "";
  try {
    roomId = request.nextUrl.pathname.split("/")[3] || "";
    const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw new ApiError("Room token required", 401);
    const verified = await requireRoomAdmin(token, roomId, "Host or co-host permission required");
    actor = verified.identity;

    const body = await request.json().catch(() => null);
    const parsed = schemas[kind].safeParse(body);
    if (!parsed.success) throw new ApiError("Invalid moderation request", 400);
    target = parsed.data.identity;
    if (actor === target) throw new ApiError("Cannot moderate yourself", 403);

    const limit = await getStore().checkRateLimit(
      `${REDIS_KEY_PREFIX}participant-moderation:${roomId}:${actor}`,
      30,
      60,
    );
    if (!limit.allowed) throw new ApiError("Too many moderation actions", 429);

    const room = await ConferenceRoomDao.getConferenceRoom({ roomId });
    if (!room || room.status !== StatusType.Active) {
      throw new ApiError("Moderation requires an active meeting", 409);
    }

    await dbConnect();
    const caller = await RoomMember.findOne({ roomId, identity: actor });
    if (!caller || !isAdminRole(caller.role)) {
      throw new ApiError("Current admin membership required; rejoin the room", 403);
    }
    // A member without a record joined outside the app (no role): treat as a participant.
    const member = await RoomMember.findOne({ roomId, identity: target });
    const targetRole = member?.role ?? ParticipantRole.PARTICIPANT;
    // Never the host; only the host may mute or remove a co-host.
    if (isAdminRole(targetRole)) {
      if (targetRole === ParticipantRole.HOST || caller.role !== ParticipantRole.HOST) {
        throw new ApiError(
          kind === "remove"
            ? "Only the host can remove a co-host"
            : "Only the host can mute a co-host",
          403,
        );
      }
    }

    const service = new RoomServiceClient(
      config.LIVEKIT_URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:"),
      config.LIVEKIT_API_KEY,
      config.LIVEKIT_API_SECRET,
      { requestTimeout: 10 },
    );
    await service.getParticipant(roomId, actor);
    if (kind === "remove") {
      await service.removeParticipant(roomId, target);
    } else {
      await service.mutePublishedTrack(
        roomId,
        target,
        String((parsed.data as { trackSid?: string }).trackSid ?? ""),
        true,
      );
    }
    logger.info("Participant moderated", { roomId, actor, target, kind });
    return ApiResponse.success({ identity: target, kind });
  } catch (error) {
    logger.warn("Participant moderation failed", {
      roomId,
      actor,
      target,
      kind,
      status: error instanceof ApiError ? error.message : "LiveKit or database unavailable",
    });
    return ApiResponse.fromError(
      error,
      kind === "remove" ? "Failed to remove participant" : "Failed to mute participant",
    );
  }
}
