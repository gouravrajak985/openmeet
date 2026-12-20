import { startRecording } from "@/server/services/livekit/recording.service";
import { deleteRoom } from "../livekit/delete-room";
import { createRoom } from "../livekit/create-room";
import { stopEgress } from "../livekit/egress";
import { ConferenceRoomDao } from "../../dao/conferenceroom-dao";
import { ApiClientDao } from "../../dao/api-client-dao";
import { RecordingDao } from "../../dao/recording-dao";
import { ApiError } from "../../utils/api-helper";
import { dbConnect } from "../../utils/db-connect";
import { logger } from "../../utils/logger";
import { config } from "../../utils/config";
import {
  StatusType,
  IConferenceRoom,
  ConferenceRoomType,
  JoinType,
  RecordingStatus,
  RegistrationMethod,
} from "@/server/types/conferenceroom.types";

export interface EndSessionOptions {
  roomId: string;
}

export interface GetSessionOptions {
  roomId: string;
}

export interface StartSessionOptions {
  roomId: string;
}

// Public shape of a conference room, safe to return to the browser (never
// includes the passcode hash itself — just whether one is set).
export interface PublicMeetDetails {
  roomId: string;
  roomCode: string;
  status: StatusType;
  type: ConferenceRoomType;
  joinType?: JoinType | null;
  /** How attendees register for a registered webinar (null = Google, legacy). */
  registrationMethod?: RegistrationMethod | null;
  isRecording: boolean;
  isTranscription: boolean;
  hasPasscode: boolean;
  startedAt: Date | null;
  endedAt: Date | null;
  /** Shown on the brand screen (no camera on, nothing shared). */
  brandName: string | null;
  /** Meetings: people who open the link ask to join and wait for a host. */
  locked: boolean;
}

export function toPublicMeetDetails(room: IConferenceRoom): PublicMeetDetails {
  return {
    roomId: room.roomId,
    roomCode: room.roomCode,
    status: room.status,
    type: room.type,
    joinType: room.joinType || null,
    registrationMethod: room.registrationMethod || null,
    isRecording: room.isRecording,
    isTranscription: room.isTranscription,
    hasPasscode: Boolean(room.passcode),
    startedAt: room.startedAt,
    endedAt: room.endedAt,
    brandName: room.brandName ?? null,
    locked: room.locked === true,
  };
}

export async function endSession({ roomId }: EndSessionOptions): Promise<IConferenceRoom> {
  await dbConnect();
  // 1. Fetch conference room
  const conferenceRoom = await ConferenceRoomDao.getConferenceRoom({ roomId });
  if (!conferenceRoom) {
    throw new ApiError("Meeting not found", 404);
  }
  if (conferenceRoom.status === StatusType.Ended) {
    return conferenceRoom;
  }
  // 2. Update status to ended in MongoDB
  const endedConferenceRoom = await ConferenceRoomDao.endConferenceRoom(roomId);
  if (!endedConferenceRoom) {
    throw new ApiError("Failed to end meeting in database", 500);
  }

  // 3. Stop any active recordings (egress) associated with this room
  try {
    const activeRecordings = await RecordingDao.getRecordings({
      roomId,
      recordingStatus: RecordingStatus.RECORDING,
    });
    await Promise.all(
      activeRecordings.map(async (rec) => {
        logger.info(`Stopping egress recording for room: ${roomId}, egressId: ${rec.egressId}`);
        try {
          await stopEgress(rec.egressId);
          await RecordingDao.updateRecording(
            { egressId: rec.egressId },
            {
              recordingStatus: RecordingStatus.COMPLETED,
              endedAt: new Date(),
            },
          );
        } catch (egrErr) {
          logger.error(`Failed to stop egress ${rec.egressId}`, egrErr);
          await RecordingDao.updateRecording(
            { egressId: rec.egressId },
            {
              recordingStatus: RecordingStatus.FAILED,
              endedAt: new Date(),
            },
          );
        }
      }),
    );
  } catch (recErr) {
    logger.error("Error stopping room recordings", recErr);
  }

  // 4. Delete the room on LiveKit server
  try {
    await deleteRoom(roomId);
  } catch (lkErr) {
    logger.error(`Failed to delete room ${roomId} on LiveKit`, lkErr);
    // Ignore if room does not exist on LiveKit anymore
  }

  return endedConferenceRoom;
}

// Name for the brand screen: the API client that created the session, or for
// dashboard sessions the owner's most recent API client. Null hides the name.
async function resolveBrandName(room: IConferenceRoom): Promise<string | null> {
  if (room.brandName) return room.brandName;
  if (!room.createdBy) return null;
  try {
    const [client] = await ApiClientDao.getApiClients(
      { createdBy: room.createdBy },
      { select: "name", sort: { createdAt: -1 }, limit: 1 },
    );
    return client?.name || null;
  } catch {
    return null;
  }
}

export async function startSession({ roomId }: StartSessionOptions): Promise<IConferenceRoom> {
  await dbConnect();

  const conferenceRoom = await ConferenceRoomDao.getConferenceRoom({ roomId });
  if (!conferenceRoom) {
    throw new ApiError("Meeting not found", 404);
  }
  if (conferenceRoom.status === StatusType.Ended) {
    throw new ApiError("Meeting already ended", 400);
  }
  if (conferenceRoom.status === StatusType.Active) {
    return conferenceRoom;
  }

  // Room must exist on the LiveKit server before Egress can record it.
  const brandName = await resolveBrandName(conferenceRoom);
  if (brandName && !conferenceRoom.brandName) {
    // Saved so every join (meeting details) and every recording can read it.
    await ConferenceRoomDao.updateConferenceRoomByRoomId(roomId, { brandName }).catch(() => null);
  }
  await createRoom(roomId, undefined, brandName);

  const startedConferenceRoom = await ConferenceRoomDao.startConferenceRoom(roomId);
  if (!startedConferenceRoom) {
    // Lost a race with a concurrent start — re-fetch and return the
    // now-active room rather than erroring.
    const current = await ConferenceRoomDao.getConferenceRoom({ roomId });
    if (current?.status === StatusType.Active) {
      return current;
    }
    throw new ApiError("Failed to start meeting", 500);
  }

  // Record if the session asked for it, or every session with RECORD_ALL_SESSIONS.
  // isRecording is the "recording running" lock; a create-time true only means
  // "record this one", so release it before starting.
  if (startedConferenceRoom.isRecording || config.RECORD_ALL_SESSIONS) {
    await ConferenceRoomDao.updateConferenceRoomByRoomId(roomId, { isRecording: false });
    try {
      await startRecording(roomId, "meeting started");
    } catch (recError) {
      logger.error("Failed to start meeting recording", recError);
      // Log and continue — the host can still join even if recording fails.
    }
  }

  return startedConferenceRoom;
}

export async function getSessionDetails({ roomId }: GetSessionOptions): Promise<IConferenceRoom> {
  if (!roomId) {
    throw new ApiError("Room ID is required", 400);
  }
  const sessionDetails = await ConferenceRoomDao.getConferenceRoom({ roomId });
  if (!sessionDetails) {
    throw new ApiError("Meeting not found", 404);
  }
  return sessionDetails;
}
