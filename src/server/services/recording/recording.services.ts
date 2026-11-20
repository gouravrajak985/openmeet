import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { RecordingDao } from "@/server/dao/recording-dao";
import { ConferenceRoomType } from "@/server/types/conferenceroom.types";
import { IRecordingDocument } from "@/server/types/conferenceroom.types";
import User from "@/server/models/user-model";

export interface IUserRecording {
  egressId: string;
  roomId: string;
  meetCode: string;
  type: "meet" | "webinar";
  recordingStatus: string;
  duration?: number;
  startedAt?: Date;
  endedAt?: Date;
  createdAt: Date;
  hasFile: boolean;
  creator?: { name: string; email: string } | null;
}

function toPublicRecording(
  recording: IRecordingDocument,
  meta: { roomCode: string; type: ConferenceRoomType } | undefined,
  creator?: { name: string; email: string } | null,
): IUserRecording {
  return {
    egressId: recording.egressId,
    roomId: recording.roomId,
    meetCode: meta?.roomCode ?? recording.roomId,
    type: meta?.type === ConferenceRoomType.Webinar ? "webinar" : "meet",
    recordingStatus: recording.recordingStatus,
    duration: recording.duration,
    startedAt: recording.startedAt,
    endedAt: recording.endedAt,
    createdAt: recording.createdAt,
    hasFile: Boolean(recording.s3Bucket && recording.s3ObjectKey),
    creator,
  };
}

/**
 * Lists every recording across all sessions the given user owns, newest first.
 * Ownership is resolved via ConferenceRoom.createdBy — a user only ever sees
 * recordings from their own meets/webinars, never anyone else's.
 */
export async function getUserRecordings(userId: string): Promise<IUserRecording[]> {
  const rooms = await ConferenceRoomDao.getConferenceRooms({ createdBy: userId }, [
    "roomId",
    "roomCode",
    "type",
  ]);
  if (rooms.length === 0) return [];

  const roomMeta = new Map(rooms.map((r) => [r.roomId, { roomCode: r.roomCode, type: r.type }]));
  const roomIds = rooms.map((r) => r.roomId);

  const recordings = await RecordingDao.getRecordings(
    { roomId: { $in: roomIds } },
    { sort: { createdAt: -1 } },
  );

  return recordings.map((rec) => toPublicRecording(rec, roomMeta.get(rec.roomId)));
}

/**
 * Admin-only: every recording across every user's sessions, newest first,
 * each tagged with its creator.
 */
export async function getAllRecordings(): Promise<IUserRecording[]> {
  const rooms = await ConferenceRoomDao.getConferenceRooms({}, [
    "roomId",
    "roomCode",
    "type",
    "createdBy",
  ]);
  if (rooms.length === 0) return [];

  const roomMeta = new Map(
    rooms.map((r) => [r.roomId, { roomCode: r.roomCode, type: r.type, createdBy: r.createdBy }]),
  );
  const roomIds = rooms.map((r) => r.roomId);

  const creatorIds = [
    ...new Set(rooms.map((r) => r.createdBy).filter((id): id is string => Boolean(id))),
  ];
  const creators =
    creatorIds.length > 0
      ? await User.find({ _id: { $in: creatorIds } })
          .select("name email")
          .lean()
      : [];
  const creatorMap = new Map(
    creators.map((c) => [String(c._id), { name: c.name, email: c.email }]),
  );

  const recordings = await RecordingDao.getRecordings(
    { roomId: { $in: roomIds } },
    { sort: { createdAt: -1 } },
  );

  return recordings.map((rec) => {
    const meta = roomMeta.get(rec.roomId);
    const creator = meta?.createdBy ? (creatorMap.get(meta.createdBy) ?? null) : null;
    return toPublicRecording(rec, meta, creator);
  });
}

/**
 * Lists recordings for a single session. Scoped to the given user unless
 * isAdmin is true, in which case any session's recordings can be fetched.
 * Returns null if the session doesn't exist or isn't accessible.
 */
export async function getSessionRecordings(
  userId: string,
  meetId: string,
  isAdmin: boolean = false,
): Promise<IUserRecording[] | null> {
  const filter: Record<string, unknown> = { $or: [{ roomId: meetId }, { roomCode: meetId }] };
  if (!isAdmin) {
    filter.createdBy = userId;
  }
  const room = await ConferenceRoomDao.getConferenceRoom(filter);
  if (!room) return null;

  const recordings = await RecordingDao.getRecordings(
    { roomId: room.roomId },
    { sort: { createdAt: -1 } },
  );

  return recordings.map((rec) =>
    toPublicRecording(rec, { roomCode: room.roomCode, type: room.type }),
  );
}

/**
 * Fetches the raw recording document for a signed-url request, scoped to the
 * requesting user's own sessions unless isAdmin is true. Returns null if not
 * found or not accessible.
 */
export async function getOwnedRecordingByEgressId(
  userId: string,
  egressId: string,
  isAdmin: boolean = false,
): Promise<IRecordingDocument | null> {
  const recording = await RecordingDao.getRecording({ egressId });
  if (!recording) return null;

  const filter: Record<string, unknown> = { roomId: recording.roomId };
  if (!isAdmin) {
    filter.createdBy = userId;
  }
  const room = await ConferenceRoomDao.getConferenceRoom(filter);
  if (!room) return null;

  return recording;
}
