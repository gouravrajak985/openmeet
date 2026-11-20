import { ApiError, ApiResponse } from "@/server/utils/api-helper";
import { runMiddlewares } from "@/server/middleware/run-middlewares";
import { requestIdMiddleware } from "@/server/middleware/requestid-middleware";
import { ipRateLimitMiddleware } from "@/server/middleware/ip-rate-limit-middleware";
import {
  userAuthMiddleware,
  UserAuthenticatedRequest,
} from "@/server/middleware/user-auth-middleware";
import { dashboardAccessMiddleware } from "@/server/middleware/dashboard-access-middleware";
import { getOwnedRecordingByEgressId } from "@/server/services/recording/recording.services";
import { getPresignedRecordingUrl, RecordingUrlMode } from "@/server/utils/s3";
import { RecordingStatus } from "@/server/types/conferenceroom.types";

function getEgressIdFromPath(request: UserAuthenticatedRequest): string | null {
  const segments = request.nextUrl.pathname.split("/").filter(Boolean);
  // .../api/dashboard/recordings/[egressId]/signed-url — egressId is second-to-last
  return segments[segments.length - 2] || null;
}

/**
 * GET /api/dashboard/recordings/[egressId]/signed-url?mode=view|download
 * Mints a short-lived presigned S3 URL for the original, full-quality
 * recording file. Only works for the requesting user's own recordings, and
 * only once the recording has actually finished uploading.
 */
async function getSignedUrlHandler(request: UserAuthenticatedRequest): Promise<Response> {
  try {
    const user = request.user;
    if (!user) {
      throw new ApiError("Unauthorized", 401);
    }

    const egressId = getEgressIdFromPath(request);
    if (!egressId) {
      throw new ApiError("Recording ID is required", 400);
    }

    const modeParam = request.nextUrl.searchParams.get("mode");
    const mode: RecordingUrlMode = modeParam === "download" ? "download" : "view";

    const recording = await getOwnedRecordingByEgressId(
      user._id.toString(),
      egressId,
      user.role === "admin",
    );
    if (!recording) {
      throw new ApiError("Recording not found", 404);
    }

    if (recording.recordingStatus !== RecordingStatus.COMPLETED) {
      throw new ApiError("Recording is not ready yet", 409);
    }
    if (!recording.s3Bucket || !recording.s3Region || !recording.s3ObjectKey) {
      throw new ApiError("Recording file is unavailable", 404);
    }

    const url = await getPresignedRecordingUrl({
      bucket: recording.s3Bucket,
      region: recording.s3Region,
      key: recording.s3ObjectKey,
      mode,
      filename: `${recording.roomId}.mp4`,
    });

    return ApiResponse.success({ url, mode });
  } catch (error) {
    return ApiResponse.fromError(error, "Failed to generate recording URL");
  }
}

export const GET = runMiddlewares(
  [requestIdMiddleware, ipRateLimitMiddleware, userAuthMiddleware, dashboardAccessMiddleware],
  getSignedUrlHandler,
);
