import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config } from "./config";

/** How long a presigned recording URL stays valid once minted. */
const SIGNED_URL_EXPIRY_SECONDS = 15 * 60;

export type RecordingUrlMode = "view" | "download";

function sanitizeFilename(name: string): string {
  return name.replace(/[^\w.\-]/g, "_");
}

/**
 * Mints a short-lived, presigned S3 GET URL for a recording object.
 * Generated on demand (never cached/stored) since presigned URLs expire —
 * callers should request one right before the user clicks View/Download.
 */
export async function getPresignedRecordingUrl(options: {
  bucket: string;
  region: string;
  key: string;
  mode: RecordingUrlMode;
  filename?: string;
}): Promise<string> {
  const client = new S3Client({
    region: options.region,
    credentials:
      config.AWS_ACCESS_KEY_ID && config.AWS_SECRET_ACCESS_KEY
        ? {
            accessKeyId: config.AWS_ACCESS_KEY_ID,
            secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
          }
        : undefined,
  });

  const filename = sanitizeFilename(
    options.filename ?? options.key.split("/").pop() ?? "recording.mp4",
  );
  const command = new GetObjectCommand({
    Bucket: options.bucket,
    Key: options.key,
    ResponseContentDisposition:
      options.mode === "download" ? `attachment; filename="${filename}"` : "inline",
  });

  return await getSignedUrl(client, command, { expiresIn: SIGNED_URL_EXPIRY_SECONDS });
}
