# Ingress and Egress in LiveKit

## Overview

LiveKit provides two important features for media input and output:

- **Ingress**: Bringing external media streams INTO LiveKit rooms
- **Egress**: Exporting media streams OUT of LiveKit rooms

```
                    ┌─────────────────────┐
   INGRESS ────────►│                     │────────► EGRESS
   (Media In)       │    LiveKit Room     │         (Media Out)
                    │                     │
   - RTMP           │   - WebRTC Tracks   │   - Recording (S3)
   - WHIP           │   - Data Channels   │   - Streaming (RTMP)
   - URL            │                     │   - Web Egress
                    └─────────────────────┘
```

## Ingress (Media Input)

Ingress allows you to bring external media sources into a LiveKit room.

### Ingress Types

| Type     | Description                    | Use Case                                |
| -------- | ------------------------------ | --------------------------------------- |
| **RTMP** | Real-Time Messaging Protocol   | Broadcasting software (OBS, Streamlabs) |
| **WHIP** | WebRTC-HTTP Ingestion Protocol | Browser-based streaming                 |
| **URL**  | Pull from URL                  | Pre-recorded content, YouTube, etc.     |

### How Ingress Works

```
┌─────────────┐     RTMP/WHIP      ┌─────────────────┐
│   OBS or    │──────────────────►│    Ingress      │
│  Streamer   │                   │    Service      │
└─────────────┘                   └────────┬────────┘
                                           │
                                           │ Publishes as
                                           │ Participant
                                           ▼
                                  ┌─────────────────┐
                                  │   LiveKit Room  │
                                  │  (Participants  │
                                  │   can view)     │
                                  └─────────────────┘
```

### SheryMeet Ingress Usage

Currently, SheryMeet does not use Ingress features. All participants join directly via WebRTC using the LiveKit client SDK. However, Ingress could be added for:

- Bringing in external speakers via RTMP
- Playing pre-recorded content
- Professional broadcast setups

## Egress (Media Output)

Egress is heavily used in SheryMeet for **meeting recording**. It exports room content to external destinations.

### Egress Types

| Type                | Description                     | SheryMeet Usage          |
| ------------------- | ------------------------------- | ------------------------ |
| **Room Composite**  | Records entire room with layout | Primary recording method |
| **Track Composite** | Records specific tracks         | Not used                 |
| **Track Egress**    | Records individual tracks       | Not used                 |
| **Web Egress**      | Records custom web page         | Not used                 |

### Room Composite Egress

SheryMeet uses Room Composite Egress for recording. It:

1. Composes all video tracks into a single view
2. Mixes all audio tracks
3. Encodes to MP4
4. Uploads to S3

```
┌─────────────────────────────────────────────────────────────┐
│                     LiveKit Room                             │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────────────┐ │
│  │ Video 1 │  │ Video 2 │  │ Video 3 │  │  Screen Share   │ │
│  └────┬────┘  └────┬────┘  └────┬────┘  └────────┬────────┘ │
│       │            │            │                │          │
│       └────────────┴────────────┴────────────────┘          │
│                            │                                 │
│                            ▼                                 │
│                  ┌─────────────────┐                        │
│                  │  Room Composite │                        │
│                  │     Egress      │                        │
│                  └────────┬────────┘                        │
└───────────────────────────┼─────────────────────────────────┘
                            │
                            ▼
                  ┌─────────────────┐
                  │   Encoder       │
                  │  (1080p, 30fps) │
                  └────────┬────────┘
                            │
                            ▼
                  ┌─────────────────┐
                  │    AWS S3       │
                  │  (MP4 Storage)  │
                  └─────────────────┘
```

### Egress Configuration in SheryMeet

```typescript
// src/server/services/livekit/egress.ts

const egressInfo = await client.startRoomCompositeEgress(
  roomId,
  new EncodedFileOutput({
    filepath: filepath, // e.g., "recordings/room123/2024-01-15.mp4"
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
    layout: "speaker", // Shows active speaker prominently
    encodingOptions: new EncodingOptions({
      width: 1920,
      height: 1080,
      framerate: 30,
      videoBitrate: 1000,
      audioBitrate: 256,
    }),
  },
);
```

### Available Layouts

| Layout           | Description                        |
| ---------------- | ---------------------------------- |
| `grid`           | Equal-sized tiles in a grid        |
| `speaker`        | Active speaker large, others small |
| `single-speaker` | Only the active speaker            |

### Egress Status Lifecycle

```
STARTING ──► ACTIVE ──► ENDING ──► COMPLETE
                │                      │
                │                      │
                ▼                      ▼
             FAILED                 ABORTED
```

### SheryMeet Recording Flow

1. **Host starts meeting** → Room created on LiveKit
2. **If recording enabled** → Egress starts automatically
3. **Egress uploads to S3** → Files stored in `recordings/{roomId}/`
4. **Webhooks notify SheryMeet** → Recording status updated in MongoDB
5. **Meeting ends** → Egress stopped, final status recorded

## Egress Webhooks

When egress status changes, LiveKit sends webhooks:

```json
{
  "event": "egress_ended",
  "egressInfo": {
    "egressId": "EG_xxx",
    "roomId": "room123",
    "status": 3, // EGRESS_COMPLETE
    "duration": 3600000000000, // nanoseconds
    "fileResults": [
      {
        "filename": "recordings/room123/2024-01-15.mp4",
        "location": "s3://bucket/recordings/room123/2024-01-15.mp4",
        "size": 104857600
      }
    ]
  }
}
```

## S3 Storage Structure

```
s3://your-bucket/
└── recordings/
    └── {roomId}/
        ├── 2024-01-15T10-30-00.mp4
        ├── 2024-01-15T14-00-00.mp4
        └── 2024-01-16T09-00-00.mp4
```

## Error Handling

SheryMeet handles egress failures gracefully:

```typescript
// Recording status is tracked in MongoDB
enum RecordingStatus {
  STARTING = "starting",
  RECORDING = "recording",
  ENDING = "ending",
  COMPLETED = "completed",
  FAILED = "failed",
  ABORTED = "aborted",
}
```

If egress fails, the webhook updates the recording document with the error, and the meeting continues without recording.

## Next Steps

- [Webhooks](./03-webhooks.md) - How SheryMeet processes LiveKit webhooks
- [Recording](./04-recording.md) - Deep dive into the recording system
