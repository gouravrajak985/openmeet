import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { RecordingDao } from "@/server/dao/recording-dao";
import { ConferenceRoomType } from "@/server/types/conferenceroom.types";
import { IRecordingDocument } from "@/server/types/conferenceroom.types";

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
}

function toPublicRecording(
  recording: IRecordingDocument,
  meta: { roomCode: string; type: ConferenceRoomType } | undefined,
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
 * Lists recordings for a single session, only if it's owned by the given user.
 * Returns null if the session doesn't exist or isn't owned by this user.
 */
export async function getSessionRecordings(
  userId: string,
  meetId: string,
): Promise<IUserRecording[] | null> {
  const room = await ConferenceRoomDao.getConferenceRoom({
    $or: [{ roomId: meetId }, { roomCode: meetId }],
    createdBy: userId,
  });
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
 * requesting user's own sessions. Returns null if not found or not owned.
 */
export async function getOwnedRecordingByEgressId(
  userId: string,
  egressId: string,
): Promise<IRecordingDocument | null> {
  const recording = await RecordingDao.getRecording({ egressId });
  if (!recording) return null;

  const room = await ConferenceRoomDao.getConferenceRoom({
    roomId: recording.roomId,
    createdBy: userId,
  });
  if (!room) return null;

  return recording;
}
