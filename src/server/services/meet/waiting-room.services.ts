import crypto from "crypto";
import mongoose from "mongoose";
import { DataPacket_Kind, RoomServiceClient } from "livekit-server-sdk";
import { ApiError } from "@/server/utils/api-helper";
import { config } from "@/server/utils/config";
import { dbConnect } from "@/server/utils/db-connect";
import { logger } from "@/server/utils/logger";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { Knock, KnockStatus, type KnockRecord } from "@/server/models/knock-model";
import { RoomMember } from "@/server/models/room-member";
import {
  ConferenceRoomType,
  IConferenceRoom,
  StatusType,
} from "@/server/types/conferenceroom.types";
import { generateToken } from "@/server/services/livekit/generate-token";
import { isAdminRole } from "@/server/services/livekit/participant-grants";
import { requireRoomAdmin } from "@/server/services/livekit/room-admin";
import { ParticipantRole } from "@/types/roles";

// The waiting room of a locked meeting. Only meetings (type "meet") have one: they are the only rooms
// that people join from the bare link. Webinars have their own registration and approval, and people
// holding a token link (the host's link, API-issued links) are invited and never wait.

// A knock whose page hasn't checked in for this long is treated as gone (the page polls every few seconds).
export const KNOCK_STALE_MS = 30_000;
// After being denied, a knock's page waits this long before it may ask again.
export const DENY_COOLDOWN_MS = 60_000;
const MAX_NAME_LENGTH = 60;

// LiveKit data topic the meeting UI listens on for waiting-room changes (useWaitingRoom).
export const WAITING_ROOM_TOPIC = "waiting-room";

export interface KnockView {
  knockId: string;
  name: string;
  email: null;
  verified: false;
  knockedAt: Date;
}

export interface KnockStatusView {
  status: KnockStatus;
  token?: string;
  retryAfterSeconds?: number;
}

function toKnockView(knock: KnockRecord): KnockView {
  return {
    knockId: knock._id.toString(),
    name: knock.name,
    email: null,
    verified: false,
    knockedAt: knock.createdAt,
  };
}

function roomService(): RoomServiceClient {
  const host = config.LIVEKIT_URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
  return new RoomServiceClient(host, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
    requestTimeout: 10,
  });
}

// Best effort: if the room isn't running yet, or nobody is listening, the next list fetch catches up.
async function sendToRoom(roomId: string, payload: object, identities?: string[]): Promise<void> {
  if (identities && identities.length === 0) return;
  try {
    await roomService().sendData(
      roomId,
      new TextEncoder().encode(JSON.stringify(payload)),
      DataPacket_Kind.RELIABLE,
      { topic: WAITING_ROOM_TOPIC, ...(identities ? { destinationIdentities: identities } : {}) },
    );
  } catch (err) {
    logger.debug(`Waiting-room message not delivered to ${roomId}`, { error: err });
  }
}

// Knocker names go to hosts and co-hosts only, never to everyone in the room.
async function notifyAdmins(roomId: string, payload: object): Promise<void> {
  await dbConnect();
  const members = await RoomMember.find({ roomId }).select("identity role").lean();
  const identities = members
    .filter((member) => isAdminRole(member.role))
    .map((member) => member.identity);
  await sendToRoom(roomId, payload, identities);
}

export async function getMeeting(roomId: string): Promise<IConferenceRoom> {
  const room = await ConferenceRoomDao.getConferenceRoom({ roomId });
  if (!room) throw new ApiError("Meeting not found", 404);
  if (room.type !== ConferenceRoomType.Meeting) {
    throw new ApiError("Only meetings have a waiting room", 400);
  }
  return room;
}

function assertWaitingRoom(room: IConferenceRoom): void {
  if (room.status === StatusType.Ended) throw new ApiError("This meeting has ended", 410);
  if (!room.locked) throw new ApiError("This meeting has no waiting room", 400);
}

function parseKnockId(knockId: string): mongoose.Types.ObjectId {
  if (!mongoose.Types.ObjectId.isValid(knockId)) throw new ApiError("Knock not found", 404);
  return new mongoose.Types.ObjectId(knockId);
}

export async function knock(room: IConferenceRoom, name: string): Promise<{ knockToken: string }> {
  assertWaitingRoom(room);
  const displayName = name.trim();
  if (!displayName || displayName.length > MAX_NAME_LENGTH) {
    throw new ApiError(`Enter a name between 1 and ${MAX_NAME_LENGTH} characters`, 400);
  }
  await dbConnect();
  const secret = crypto.randomBytes(24).toString("base64url");
  const created = await Knock.create({ roomId: room.roomId, secret, name: displayName });
  await notifyAdmins(room.roomId, { type: "knock", knock: toKnockView(created.toObject()) });
  return { knockToken: secret };
}

// Looking a knock up by its secret doubles as a heartbeat: the knocker's page is still open.
export async function pollKnock(room: IConferenceRoom, secret: string): Promise<KnockStatusView> {
  await dbConnect();
  const found = await Knock.findOneAndUpdate(
    { roomId: room.roomId, secret },
    { $set: { lastSeenAt: new Date() } },
    { returnDocument: "after" },
  ).lean<KnockRecord>();
  if (!found) throw new ApiError("Knock not found", 404);
  if (found.status === KnockStatus.Admitted) {
    return { status: found.status, token: found.token ?? undefined };
  }
  if (found.status === KnockStatus.Denied) {
    const waitMs = (found.decidedAt?.getTime() ?? 0) + DENY_COOLDOWN_MS - Date.now();
    return { status: found.status, retryAfterSeconds: Math.max(0, Math.ceil(waitMs / 1000)) };
  }
  if (found.status === KnockStatus.Waiting && room.status === StatusType.Ended) {
    throw new ApiError("This meeting has ended", 410);
  }
  return { status: found.status };
}

export async function cancelKnock(room: IConferenceRoom, secret: string): Promise<void> {
  await dbConnect();
  await Knock.updateOne(
    { roomId: room.roomId, secret, status: KnockStatus.Waiting },
    { $set: { status: KnockStatus.Cancelled, decidedAt: new Date() } },
  );
  await notifyAdmins(room.roomId, { type: "changed" });
}

export async function listWaiting(room: IConferenceRoom): Promise<KnockView[]> {
  await dbConnect();
  const knocks = await Knock.find({
    roomId: room.roomId,
    status: KnockStatus.Waiting,
    lastSeenAt: { $gte: new Date(Date.now() - KNOCK_STALE_MS) },
  })
    .sort({ createdAt: 1 })
    .lean<KnockRecord[]>();
  return knocks.map(toKnockView);
}

// The token is issued at admission, so the knocker's next poll can connect straight away. Only a waiting
// knock can be decided, so two hosts clicking at once can't both act on it.
async function admitOne(
  room: IConferenceRoom,
  knockId: mongoose.Types.ObjectId,
): Promise<KnockRecord | null> {
  const target = await Knock.findOne({
    _id: knockId,
    roomId: room.roomId,
    status: KnockStatus.Waiting,
  }).lean<KnockRecord>();
  if (!target) return null;
  const token = await generateToken({
    roomId: room.roomId,
    participant: { name: target.name, role: ParticipantRole.PARTICIPANT },
    room,
  });
  return Knock.findOneAndUpdate(
    { _id: knockId, roomId: room.roomId, status: KnockStatus.Waiting },
    { $set: { status: KnockStatus.Admitted, token, decidedAt: new Date() } },
    { returnDocument: "after" },
  ).lean<KnockRecord>();
}

export async function admitKnock(room: IConferenceRoom, knockId: string): Promise<KnockView> {
  if (room.status === StatusType.Ended) throw new ApiError("This meeting has ended", 410);
  await dbConnect();
  const admitted = await admitOne(room, parseKnockId(knockId));
  if (!admitted) throw new ApiError("Knock not found or already answered", 404);
  await notifyAdmins(room.roomId, { type: "changed" });
  return toKnockView(admitted);
}

export async function denyKnock(room: IConferenceRoom, knockId: string): Promise<KnockView> {
  await dbConnect();
  const denied = await Knock.findOneAndUpdate(
    { _id: parseKnockId(knockId), roomId: room.roomId, status: KnockStatus.Waiting },
    { $set: { status: KnockStatus.Denied, decidedAt: new Date() } },
    { returnDocument: "after" },
  ).lean<KnockRecord>();
  if (!denied) throw new ApiError("Knock not found or already answered", 404);
  await notifyAdmins(room.roomId, { type: "changed" });
  return toKnockView(denied);
}

// Admits everyone currently waiting, including knocks that look stale: they cost nothing if nobody polls them.
export async function admitAll(room: IConferenceRoom): Promise<number> {
  if (room.status === StatusType.Ended) return 0;
  await dbConnect();
  const waiting = await Knock.find({ roomId: room.roomId, status: KnockStatus.Waiting })
    .select("_id")
    .lean<KnockRecord[]>();
  let admitted = 0;
  for (const item of waiting) {
    if (await admitOne(room, item._id)) admitted += 1;
  }
  if (admitted > 0) await notifyAdmins(room.roomId, { type: "changed" });
  return admitted;
}

// Locks or opens a meeting. Only newcomers are affected; opening it lets in everyone currently knocking.
// Everyone in the room hears about it, so every host's lock switch stays in sync.
export async function setMeetingLocked(
  room: IConferenceRoom,
  locked: boolean,
): Promise<IConferenceRoom> {
  if (room.status === StatusType.Ended) throw new ApiError("This meeting has ended", 410);
  if (room.locked === locked) return room;
  const updated = await ConferenceRoomDao.updateConferenceRoomByRoomId(room.roomId, { locked });
  if (!updated) throw new ApiError("Meeting not found", 404);
  const next = updated.toObject() as IConferenceRoom;
  if (!locked) await admitAll(next);
  await sendToRoom(room.roomId, {
    type: "mode-changed",
    mode: locked ? "waiting_room" : "open",
  });
  return next;
}

/** Host-only waiting-room routes: the caller's room token must belong to a host or co-host of this meeting. */
export async function requireMeetingAdmin(
  roomId: string,
  authorization: string | null,
): Promise<IConferenceRoom> {
  const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new ApiError("Room token required", 401);
  await requireRoomAdmin(token, roomId, "Only the host or co-host can manage the waiting room");
  return getMeeting(roomId);
}
