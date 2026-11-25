import {
  EgressClient,
  EncodedFileOutput,
  S3Upload,
  EncodingOptions,
  EgressInfo,
  EgressStatus,
} from "livekit-server-sdk";
import { config } from "../../utils/config";
import { logger } from "@/server/utils/logger";
import { ApiError } from "@/server/utils/api-helper";

export async function startRoomRecording(
  roomId: string,
  filepath: string,
): Promise<EgressInfo | null> {
  const host = config.LIVEKIT_URL.replace("wss://", "https://").replace("ws://", "http://");
  const client = new EgressClient(host, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);

  if (!config.AWS_ACCESS_KEY_ID || !config.AWS_SECRET_ACCESS_KEY) {
    if (config.NODE_ENV === "production") {
      throw new Error("AWS S3 configuration is missing. Recording cannot be started.");
    }
    logger.error("AWS S3 configuration is missing. skipping the recording.");
    return null;
  }

  logger.info(`Starting room composite egress for room ${roomId} with default template`);

  // RoomCompositeEgress with the egress image's own template (sherymeet-egress/template-default)
  // Layout from RECORDING_LAYOUT: "pip" (default), "grid", "speaker", "single-speaker" (+ "-light")
  const egressInfo = await client.startRoomCompositeEgress(
    roomId,
    new EncodedFileOutput({
      filepath: filepath,
      output: {
        case: "s3",
        value: new S3Upload({
          accessKey: config.AWS_ACCESS_KEY_ID,
          secret: config.AWS_SECRET_ACCESS_KEY,
          region: config.AWS_S3_REGION,
          bucket: config.AWS_S3_BUCKET_NAME,
        }),
      },
    }),
    {
      layout: config.RECORDING_LAYOUT,
      // The recorder (sherymeet-egress) saves files in constant-quality mode:
      // a still slide costs almost nothing, motion gets more bits. videoBitrate
      // is only the cap for heavy motion. About 200-350 MB per 2-hour class.
      // Speech needs no more than 64 kbps audio.
      encodingOptions: new EncodingOptions({
        // 1440p so screen-share text stays sharp (the share is up to 2560 px).
        width: 2560,
        height: 1440,
        framerate: 30,
        videoBitrate: 4500,
        audioBitrate: 64,
      }),
    },
  );
  return egressInfo;
}

export async function stopEgress(egressId: string): Promise<EgressInfo> {
  const host = config.LIVEKIT_URL.replace("wss://", "https://").replace("ws://", "http://");
  const client = new EgressClient(host, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const egresses = await client.listEgress({
    egressId,
  });
  const egress = egresses[0];
  if (!egress) {
    throw new ApiError(`Egress with ID ${egressId} not found`, 404);
  }
  if (egress.status === EgressStatus.EGRESS_ENDING) {
    throw new ApiError(`Egress with ID ${egressId} is already ending`, 409);
  }
  const egressInfo = await client.stopEgress(egressId);
  return egressInfo;
}

export async function listRoomEgresses(roomId: string): Promise<EgressInfo[]> {
  const host = config.LIVEKIT_URL.replace("wss://", "https://").replace("ws://", "http://");
  const client = new EgressClient(host, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const egresses = await client.listEgress({ roomName: roomId });
  return egresses;
}

export async function getActiveRoomEgress(roomId: string): Promise<EgressInfo | null> {
  const egresses = await listRoomEgresses(roomId);
  const activeEgress = egresses.find(
    (e) => e.status === EgressStatus.EGRESS_ACTIVE || e.status === EgressStatus.EGRESS_STARTING,
  );
  return activeEgress || null;
}

export async function stopRoomRecording(roomId: string): Promise<EgressInfo | null> {
  const activeEgress = await getActiveRoomEgress(roomId);
  if (!activeEgress) {
    return null;
  }
  return await stopEgress(activeEgress.egressId);
}
