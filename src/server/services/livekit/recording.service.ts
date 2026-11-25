import { RoomServiceClient } from "livekit-server-sdk";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { RecordingDao } from "@/server/dao/recording-dao";
import { RecordingStatus, StatusType } from "@/server/types/conferenceroom.types";
import { ApiError } from "@/server/utils/api-helper";
import { config } from "@/server/utils/config";
import { logger } from "@/server/utils/logger";
import { getActiveRoomEgress, startRoomRecording, stopRoomRecording } from "./egress";
import { ensureRoomBrandName } from "./create-room";

// One place that starts and stops room recordings, used by the Record button,
// the meeting start, and the LiveKit webhooks.
//
// ConferenceRoom.isRecording means "a recording is running now" and is the lock
// that keeps two recordings from starting for the same room. With
// RECORD_ALL_SESSIONS (default on) every session records while a host or
// co-host is in the room:
//   - it starts when the meeting starts, and again when an admin (re)joins;
//   - when the last admin leaves it stops, so the file is saved to S3;
//   - the next admin who joins starts a new recording (a new file).

const ADMIN_ROLES = new Set(["host", "co_host"]);
/** wait before stopping on admin leave, so a reconnect/rejoin does not split the file */
const ADMIN_LEFT_GRACE_MS = 45_000;

const pendingStops = new Map<string, ReturnType<typeof setTimeout>>();

function roomService() {
  const host = config.LIVEKIT_URL.replace("wss://", "https://").replace("ws://", "http://");
  return new RoomServiceClient(host, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
}

/** role from a participant's token metadata ({participant:{role}}); "participant" if unknown */
export function roleFromMetadata(metadata?: string | null): string {
  if (!metadata) return "participant";
  try {
    const parsed = JSON.parse(metadata);
    return parsed?.participant?.role || "participant";
  } catch {
    return "participant";
  }
}
export const isAdminRole = (role: string) => ADMIN_ROLES.has(role);

export type StartResult = { egressId: string; status: RecordingStatus; alreadyRunning: boolean };

/**
 * Starts a recording unless one is running. Throws ApiError(409) only when the
 * lock is held but no recording can be found (a start is in progress).
 */
export async function startRecording(roomId: string, source: string): Promise<StartResult> {
  const running = await RecordingDao.getRecording({
    roomId,
    recordingStatus: { $in: [RecordingStatus.STARTING, RecordingStatus.RECORDING] },
  });
  if (running) {
    return { egressId: running.egressId, status: running.recordingStatus, alreadyRunning: true };
  }

  let locked = await ConferenceRoomDao.updateConferenceRoomAtomic(
    { roomId, isRecording: false, status: StatusType.Active },
    { isRecording: true },
  );
  if (!locked) {
    const room = await ConferenceRoomDao.getConferenceRoom({ roomId });
    if (!room || room.status !== StatusType.Active)
      throw new ApiError("Meeting not found or not active", 404);
    // The flag says recording but no recording is running: a stale flag (the
    // egress ended without us hearing) or a start in progress. Check LiveKit.
    const egress = await getActiveRoomEgress(roomId).catch(() => null);
    if (egress) {
      return { egressId: egress.egressId, status: RecordingStatus.RECORDING, alreadyRunning: true };
    }
    const updatedAt = (room as { updatedAt?: Date }).updatedAt;
    if (updatedAt && Date.now() - new Date(updatedAt).getTime() < 60_000) {
      throw new ApiError("A recording is already starting for this room", 409);
    }
    logger.warn(`Recording flag for ${roomId} was stale; starting a new recording`);
    locked = await ConferenceRoomDao.updateConferenceRoomByRoomId(roomId, { isRecording: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filepath = `recordings/${roomId}/${timestamp}.mp4`;
  try {
    // The recorder reads the brand screen name from the room metadata.
    const brandSource = locked ?? (await ConferenceRoomDao.getConferenceRoom({ roomId }));
    await ensureRoomBrandName(roomId, brandSource?.brandName);
    const egressInfo = await startRoomRecording(roomId, filepath);
    if (!egressInfo) throw new ApiError("Failed to start recording - S3 not configured", 500);
    await RecordingDao.createRecording({
      conferenceRoomId: String(locked?._id),
      roomId,
      egressId: egressInfo.egressId,
      recordingStatus: RecordingStatus.RECORDING,
      startedAt: new Date(),
      s3Bucket: config.AWS_S3_BUCKET_NAME,
      s3Region: config.AWS_S3_REGION,
      s3ObjectKey: filepath,
    });
    logger.info(`Recording started for room ${roomId} (${source}), egress ${egressInfo.egressId}`);
    return {
      egressId: egressInfo.egressId,
      status: RecordingStatus.RECORDING,
      alreadyRunning: false,
    };
  } catch (err) {
    await ConferenceRoomDao.updateConferenceRoomByRoomId(roomId, { isRecording: false });
    throw err;
  }
}

/** Stops the running recording (the file is uploaded to S3 when the egress ends). */
export async function stopRecording(roomId: string, source: string) {
  cancelPendingStop(roomId);
  const active = await RecordingDao.getRecording({
    roomId,
    recordingStatus: { $in: [RecordingStatus.STARTING, RecordingStatus.RECORDING] },
  });
  let stopped = null;
  try {
    stopped = await stopRoomRecording(roomId);
  } catch (err) {
    logger.warn(
      `Stopping recording for ${roomId} (${source}) failed; it may have ended already`,
      err,
    );
  }
  await ConferenceRoomDao.updateConferenceRoomByRoomId(roomId, { isRecording: false });
  if (stopped || active) logger.info(`Recording stopped for room ${roomId} (${source})`);
  return {
    stopped: !!(stopped || active),
    egressId: stopped?.egressId || active?.egressId || null,
  };
}

/** RECORD_ALL_SESSIONS: start a recording if none is running. Never throws. */
export async function ensureRecording(roomId: string, source: string) {
  if (!config.RECORD_ALL_SESSIONS) return;
  cancelPendingStop(roomId);
  try {
    const room = await ConferenceRoomDao.getConferenceRoom({ roomId });
    if (!room || room.status !== StatusType.Active) return;
    await startRecording(roomId, source);
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 409) return;
    logger.error(`Auto-recording for room ${roomId} (${source}) failed`, err);
  }
}

function cancelPendingStop(roomId: string) {
  const t = pendingStops.get(roomId);
  if (t) {
    clearTimeout(t);
    pendingStops.delete(roomId);
  }
}

/**
 * An admin left: after a grace period, if no host or co-host is in the room,
 * stop the recording so it is saved. A rejoin within the grace period keeps
 * one continuous file.
 */
export function scheduleStopIfNoAdmin(roomId: string) {
  if (!config.RECORD_ALL_SESSIONS) return;
  cancelPendingStop(roomId);
  pendingStops.set(
    roomId,
    setTimeout(async () => {
      pendingStops.delete(roomId);
      try {
        const participants = await roomService().listParticipants(roomId);
        const adminPresent = participants.some((p) => isAdminRole(roleFromMetadata(p.metadata)));
        if (adminPresent) return;
        await stopRecording(roomId, "last admin left");
      } catch (err) {
        // the room is gone (everyone left): the egress ends with it and uploads
        logger.info(`Admin-left check for ${roomId} skipped: ${String(err)}`);
        await ConferenceRoomDao.updateConferenceRoomByRoomId(roomId, { isRecording: false }).catch(
          () => {},
        );
      }
    }, ADMIN_LEFT_GRACE_MS),
  );
}

/** The egress ended (stopped, room closed, failed): release the lock. */
export async function recordingEnded(roomId: string) {
  const running = await RecordingDao.getRecording({
    roomId,
    recordingStatus: { $in: [RecordingStatus.STARTING, RecordingStatus.RECORDING] },
  });
  if (!running)
    await ConferenceRoomDao.updateConferenceRoomByRoomId(roomId, { isRecording: false });
}
