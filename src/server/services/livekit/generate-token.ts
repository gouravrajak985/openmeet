import crypto from "crypto";
import { AccessToken } from "livekit-server-sdk";
import { IParticipant, ParticipantRole } from "@/types/roles";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { config } from "@/server/utils/config";
import {
  ConferenceRoomType,
  IConferenceRoom,
  StatusType,
} from "@/server/types/conferenceroom.types";
import { ApiError } from "@/server/utils/api-helper";
import { RoomMember } from "@/server/models/room-member";
import { dbConnect } from "@/server/utils/db-connect";
import { participantGrants, isAdminRole } from "./participant-grants";

export async function generateToken({
  roomId,
  participant,
  identity: providedIdentity,
  room: loadedRoom,
}: {
  roomId: string;
  participant: IParticipant;
  identity?: string;
  /**
   * The full room document if the caller already loaded it for this request.
   * Saves a second database read on hot join paths. The checks below still run
   * on it, so passing it never skips the "ended" check. Must be the room for
   * `roomId` with all fields (not a partial `select`).
   */
  room?: IConferenceRoom;
}): Promise<string> {
  const room =
    loadedRoom && loadedRoom.roomId === roomId
      ? loadedRoom
      : await ConferenceRoomDao.getConferenceRoom({ roomId });
  if (!room || room.status === StatusType.Ended) throw new ApiError("Meeting unavailable", 404);
  await dbConnect();
  const email = participant.email?.trim().toLowerCase();
  // Look up existing member by email to preserve promoted roles (e.g., CO_HOST).
  // HOST records require admin caller to prevent impersonation; CO_HOST and below are allowed.
  let member = email ? await RoomMember.findOne({ roomId, email }) : null;
  if (member?.role === ParticipantRole.HOST && !isAdminRole(participant.role)) {
    // Non-admin caller cannot retrieve HOST member record - prevents host impersonation
    member = null;
  }
  if (!member) {
    const scope = isAdminRole(participant.role) ? participant.role : "attendee";
    const identity = providedIdentity
      ? providedIdentity
      : email
        ? crypto
            .createHmac("sha256", config.LIVEKIT_API_SECRET)
            .update(JSON.stringify([roomId, email, scope]))
            .digest("hex")
        : crypto.randomUUID();
    member = await RoomMember.findOneAndUpdate(
      { roomId, identity },
      {
        $setOnInsert: {
          roomId,
          identity,
          name: participant.name,
          email,
          role: participant.role,
        },
      },
      { upsert: true, new: true },
    );
  }
  if (!member) throw new ApiError("Could not create participant", 500);
  if (member.lockUntil > new Date())
    throw new ApiError("Permissions are changing; retry shortly", 409);
  const at = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
    identity: member.identity,
    metadata: JSON.stringify({
      participant: { name: member.name, email: member.email, role: member.role },
      roomId,
    }),
    name: member.name,
    ttl: config.LIVEKIT_TOKEN_TTL,
  });
  at.addGrant(
    participantGrants(
      roomId,
      member.role,
      room.type === ConferenceRoomType.Webinar,
      member.microphoneAllowed,
    ),
  );
  return at.toJwt();
}
