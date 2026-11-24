import { NextRequest } from "next/server";
import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { requireRoomAdmin } from "@/server/services/livekit/room-admin";
import { getActiveRoomEgress } from "@/server/services/livekit/egress";
import { startRecording, stopRecording } from "@/server/services/livekit/recording.service";
import { ConferenceRoomDao } from "@/server/dao/conferenceroom-dao";
import { RecordingDao } from "@/server/dao/recording-dao";
import { RecordingStatus, StatusType } from "@/server/types/conferenceroom.types";
import { dbConnect } from "@/server/utils/db-connect";

async function validateRequest(request: NextRequest, roomId: string) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new ApiError("Room token required", 401);

  const verified = await requireRoomAdmin(
    token,
    roomId,
    "Only the host or co-host can control recording",
  );

  const room = await ConferenceRoomDao.getConferenceRoom({ roomId });
  if (!room || room.status !== StatusType.Active) {
    throw new ApiError("Meeting not found or not active", 404);
  }

  return { verified, room };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  try {
    const { sessionId: roomId } = await params;
    if (!roomId) throw new ApiError("Room ID is required", 400);

    await validateRequest(request, roomId);
    await dbConnect();

    // Check MongoDB for active recording first
    const activeRecording = await RecordingDao.getRecording({
      roomId,
      recordingStatus: { $in: [RecordingStatus.STARTING, RecordingStatus.RECORDING] },
    });

    // Also verify with LiveKit
    const activeEgress = await getActiveRoomEgress(roomId);

    return ApiResponse.success({
      isRecording: !!activeRecording || !!activeEgress,
      egressId: activeRecording?.egressId || activeEgress?.egressId || null,
      status: activeRecording?.recordingStatus || (activeEgress ? RecordingStatus.RECORDING : null),
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to get recording status");
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  try {
    const { sessionId: roomId } = await params;
    if (!roomId) throw new ApiError("Room ID is required", 400);
    await validateRequest(request, roomId);
    await dbConnect();
    const result = await startRecording(roomId, "record button");
    if (result.alreadyRunning) {
      throw new ApiError("Recording is already active for this room", 409);
    }
    return ApiResponse.success({
      isRecording: true,
      egressId: result.egressId,
      status: result.status,
    });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to start recording");
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  let roomId: string | undefined;
  try {
    const { sessionId } = await params;
    roomId = sessionId;
    if (!roomId) throw new ApiError("Room ID is required", 400);
    await validateRequest(request, roomId);
    await dbConnect();
    const { stopped, egressId } = await stopRecording(roomId, "record button");
    return ApiResponse.success({
      isRecording: false,
      egressId,
      ...(stopped
        ? { status: RecordingStatus.COMPLETED }
        : { message: "No active recording to stop" }),
    });
  } catch (error) {
    // Ensure flag is reset even on error
    if (roomId) {
      await ConferenceRoomDao.updateConferenceRoomByRoomId(roomId, { isRecording: false }).catch(
        () => {},
      );
    }
    return ApiResponse.fromError(error, "Failed to stop recording");
  }
}
