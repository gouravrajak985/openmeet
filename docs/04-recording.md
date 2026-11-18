# Recording in SheryMeet

## Overview

SheryMeet provides meeting recording functionality using LiveKit's Egress feature. Recordings are stored in AWS S3 and tracked in MongoDB.

## Recording Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Recording Flow                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────┐     1. Start      ┌──────────┐                    │
│  │   Host   │──────Recording────►│ SheryMeet│                    │
│  │  Client  │                   │   API    │                    │
│  └──────────┘                   └────┬─────┘                    │
│                                      │                          │
│                            2. Create │                          │
│                               Egress │                          │
│                                      ▼                          │
│                               ┌──────────┐                      │
│                               │ LiveKit  │                      │
│                               │  Server  │                      │
│                               └────┬─────┘                      │
│                                    │                            │
│                         3. Compose │ & Encode                   │
│                                    │                            │
│                                    ▼                            │
│                               ┌──────────┐                      │
│                               │  Egress  │                      │
│                               │ Service  │                      │
│                               └────┬─────┘                      │
│                                    │                            │
│              4. Upload ┌───────────┴───────────┐ 5. Webhook     │
│                        │                       │                │
│                        ▼                       ▼                │
│                   ┌──────────┐           ┌──────────┐           │
│                   │   AWS    │           │ SheryMeet│           │
│                   │    S3    │           │ Webhook  │           │
│                   └──────────┘           └────┬─────┘           │
│                                               │                 │
│                                    6. Update  │                 │
│                                       MongoDB │                 │
│                                               ▼                 │
│                                         ┌──────────┐            │
│                                         │ Recording│            │
│                                         │   Doc    │            │
│                                         └──────────┘            │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## Recording Types

### Auto-Recording (On Meeting Start)

When a meeting is created with `isRecording: true`, recording starts automatically when the host starts the meeting:

```typescript
// src/server/services/server/server.services.ts

if (startedConferenceRoom.isRecording) {
  const filepath = `recordings/${roomId}_${Date.now()}.mp4`;
  const egressInfo = await startRoomRecording(roomId, filepath);

  if (egressInfo?.egressId) {
    await RecordingDao.createRecording({
      conferenceRoomId: String(startedConferenceRoom._id),
      roomId,
      egressId: egressInfo.egressId,
      recordingStatus: RecordingStatus.RECORDING,
      startedAt: new Date(),
      s3Bucket: config.AWS_S3_BUCKET_NAME,
      s3Region: config.AWS_S3_REGION,
      s3ObjectKey: filepath,
    });
  }
}
```

### Manual Recording (During Meeting)

Hosts can start/stop recording during an active meeting:

```
POST   /api/server/{sessionId}/recording  → Start recording
DELETE /api/server/{sessionId}/recording  → Stop recording
GET    /api/server/{sessionId}/recording  → Get recording status
```

## Recording API Endpoints

### Start Recording

```
POST /api/server/{sessionId}/recording
Authorization: Bearer {roomToken}
```

**Flow:**

1. Verify caller is room admin (host)
2. Atomically set `isRecording: true` on conference room
3. Check for existing active recording
4. Start LiveKit egress
5. Create recording document in MongoDB

**Response:**

```json
{
  "success": true,
  "data": {
    "isRecording": true,
    "egressId": "EG_xxx",
    "status": "recording"
  }
}
```

### Stop Recording

```
DELETE /api/server/{sessionId}/recording
Authorization: Bearer {roomToken}
```

**Flow:**

1. Verify caller is room admin
2. Find active recording in MongoDB
3. Stop LiveKit egress
4. Set `isRecording: false` on conference room
5. Webhook will update recording status when egress completes

### Get Recording Status

```
GET /api/server/{sessionId}/recording
Authorization: Bearer {roomToken}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "isRecording": true,
    "egressId": "EG_xxx",
    "status": "recording"
  }
}
```

## Recording Data Model

```typescript
// Recording document in MongoDB
interface IRecording {
  _id: ObjectId;
  conferenceRoomId: string; // Reference to conference room
  roomId: string; // Room identifier
  egressId: string; // LiveKit egress ID
  recordingStatus: RecordingStatus;
  startedAt: Date;
  endedAt?: Date;
  duration?: number; // Seconds

  // S3 Storage Info
  s3Bucket: string;
  s3Region: string;
  s3ObjectKey: string; // File path in bucket
  recordingUrl?: string; // Full S3 URL

  // File Results (from webhook)
  fileResults?: Array<{
    filename: string;
    location: string;
    size: number;
  }>;

  // Error tracking
  error?: {
    code: string;
    message: string;
  };
}
```

## Recording Status Lifecycle

```
                    ┌─────────────┐
      Start Egress  │  STARTING   │
           │        └──────┬──────┘
           │               │ Webhook (status=0)
           │               ▼
           └──────►┌─────────────┐
                   │  RECORDING  │◄──── Active recording
                   └──────┬──────┘
                          │
            ┌─────────────┼─────────────┐
            │             │             │
      Stop Egress    Error/Abort    Limit Reached
            │             │             │
            ▼             ▼             ▼
     ┌─────────────┐ ┌─────────┐ ┌─────────────┐
     │   ENDING    │ │ FAILED  │ │  ABORTED    │
     └──────┬──────┘ └─────────┘ └─────────────┘
            │
            │ Webhook (status=3)
            ▼
     ┌─────────────┐
     │  COMPLETED  │ ──── File available in S3
     └─────────────┘
```

## LiveKit Egress Configuration

```typescript
// src/server/services/livekit/egress.ts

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
    layout: "speaker", // Active speaker layout
    encodingOptions: new EncodingOptions({
      width: 1920, // Full HD
      height: 1080,
      framerate: 30, // 30 FPS
      videoBitrate: 1000, // 1 Mbps video
      audioBitrate: 256, // 256 Kbps audio
    }),
  },
);
```

## Encoding Settings

| Setting       | Value     | Notes                   |
| ------------- | --------- | ----------------------- |
| Resolution    | 1920x1080 | Full HD                 |
| Frame Rate    | 30 fps    | Standard video          |
| Video Bitrate | 1000 Kbps | Good quality            |
| Audio Bitrate | 256 Kbps  | High quality audio      |
| Video Codec   | VP8/H.264 | LiveKit default         |
| Audio Codec   | Opus      | LiveKit default         |
| Container     | MP4       | Universal compatibility |

## Layout Options

| Layout           | Description                           | Best For          |
| ---------------- | ------------------------------------- | ----------------- |
| `speaker`        | Active speaker large, others in strip | Presentations     |
| `grid`           | Equal tiles in grid                   | Group discussions |
| `single-speaker` | Only active speaker                   | Webinars          |

## S3 Configuration

Required environment variables:

```env
AWS_ACCESS_KEY_ID=your-access-key
AWS_SECRET_ACCESS_KEY=your-secret-key
AWS_S3_BUCKET_NAME=sherymeet-recordings
AWS_S3_REGION=us-east-1
```

### S3 Bucket Policy

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:PutObjectAcl"],
      "Resource": "arn:aws:s3:::sherymeet-recordings/*"
    }
  ]
}
```

## Atomic Operations

SheryMeet uses atomic MongoDB operations to prevent race conditions:

```typescript
// Atomic check: only allow if isRecording is false
const updatedRoom = await ConferenceRoomDao.updateConferenceRoomAtomic(
  { roomId, isRecording: false }, // Condition
  { isRecording: true }, // Update
);

if (!updatedRoom) {
  // Another request already started recording
  throw new ApiError("Recording is already active", 409);
}
```

## Error Handling

### Recording Start Failures

```typescript
try {
  egressInfo = await startRoomRecording(roomId, filepath);
} catch (err) {
  // Revert the isRecording flag on failure
  await ConferenceRoomDao.updateConferenceRoomByRoomId(roomId, {
    isRecording: false,
  });
  throw err;
}
```

### Missing S3 Configuration

In development, recording is skipped if S3 isn't configured:

```typescript
if (!config.AWS_ACCESS_KEY_ID || !config.AWS_SECRET_ACCESS_KEY) {
  if (config.NODE_ENV === "production") {
    throw new Error("AWS S3 configuration is missing");
  }
  logger.error("AWS S3 configuration is missing. skipping the recording.");
  return null;
}
```

## Meeting End Cleanup

When a meeting ends, all active recordings are stopped:

```typescript
// src/server/services/server/server.services.ts

const activeRecordings = await RecordingDao.getRecordings({
  roomId,
  recordingStatus: RecordingStatus.RECORDING,
});

await Promise.all(
  activeRecordings.map(async (rec) => {
    try {
      await stopEgress(rec.egressId);
      await RecordingDao.updateRecording(
        { egressId: rec.egressId },
        { recordingStatus: RecordingStatus.COMPLETED, endedAt: new Date() },
      );
    } catch (egrErr) {
      // Mark as failed if stop fails
      await RecordingDao.updateRecording(
        { egressId: rec.egressId },
        { recordingStatus: RecordingStatus.FAILED, endedAt: new Date() },
      );
    }
  }),
);
```

## Best Practices

1. **Always enable recording at creation** for important meetings
2. **Monitor S3 storage costs** - recordings can be large
3. **Implement lifecycle policies** to auto-delete old recordings
4. **Use presigned URLs** for secure download access
5. **Check webhook status** to confirm recording completion

## Next Steps

- [Webhooks](./03-webhooks.md) - How recording status is updated via webhooks
- [API Reference](./08-api-reference.md) - Complete API documentation
