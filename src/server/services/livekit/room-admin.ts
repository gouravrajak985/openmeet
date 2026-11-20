import { ParticipantRole } from "@/types/roles";
import { ApiError } from "@/server/utils/api-helper";
import { dbConnect } from "@/server/utils/db-connect";
import { RoomMember } from "@/server/models/room-member";
import { isAdminRole } from "./participant-grants";
import { verifyRoomToken, type VerifiedRoomToken } from "./verify-room-token";

/**
 * Authorizes a host-only action by the caller's CURRENT role in Mongo, not
 * the token's `roomAdmin` grant.
 *
 * A participant promoted to co-host mid-meeting keeps the token they joined
 * with (`roomAdmin: false`), and LiveKit cannot change `roomAdmin` on a
 * connected participant (`ParticipantPermission` has no such field). The
 * RoomMember record is updated on promotion and demotion, so it is the source
 * of truth: promotion works immediately and demotion takes effect on the next
 * request, without reissuing tokens. Every room token is minted from a
 * RoomMember record (generateToken / refreshRoomToken).
 */
export async function requireRoomAdmin(
  token: string,
  roomId: string,
  message = "Host or co-host permission required",
): Promise<VerifiedRoomToken & { role: ParticipantRole }> {
  const verified = await verifyRoomToken(token, roomId);
  await dbConnect();
  const member = await RoomMember.findOne({ roomId, identity: verified.identity });
  if (!member || !isAdminRole(member.role)) throw new ApiError(message, 403);
  return { ...verified, role: member.role };
}

/**
 * Whether a signed-in user may manage a webinar: an admin, its creator, or a
 * member of the room currently holding the host or co-host role.
 * Registered-webinar room members are created from the signed-in user's email.
 */
export async function isWebinarAdminUser(
  webinar: { roomId: string; createdBy?: string },
  user: { _id: { toString(): string }; email?: string; role?: string },
): Promise<boolean> {
  if (user.role === "admin") return true;
  if (webinar.createdBy === user._id.toString()) return true;
  const email = user.email?.trim().toLowerCase();
  if (!email) return false;
  await dbConnect();
  const member = await RoomMember.findOne({
    roomId: webinar.roomId,
    email,
    role: { $in: [ParticipantRole.HOST, ParticipantRole.CO_HOST] },
  });
  return !!member;
}
