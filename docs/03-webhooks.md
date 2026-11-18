# LiveKit Webhooks in SheryMeet

## Overview

LiveKit sends webhooks to notify your application about events happening on the server. SheryMeet uses webhooks primarily for tracking recording (egress) status.

## Webhook Endpoint

```
POST /api/webhooks/livekit
```

This endpoint receives all LiveKit webhook events and processes them accordingly.

## Webhook Security

LiveKit signs all webhook payloads using your API secret. SheryMeet verifies these signatures to ensure webhooks are authentic:

```typescript
// src/app/api/webhooks/livekit/route.ts

const receiver = new WebhookReceiver(apiKey, apiSecret);
const event = await receiver.receive(bodyText, authHeader || "");
```

In development mode, signature verification can be bypassed for easier testing.

## Webhook Event Types

LiveKit sends various event types:

### Room Events

| Event           | Description        | SheryMeet Usage |
| --------------- | ------------------ | --------------- |
| `room_started`  | A room was created | Logged only     |
| `room_finished` | A room was closed  | Logged only     |

### Participant Events

| Event                            | Description       | SheryMeet Usage |
| -------------------------------- | ----------------- | --------------- |
| `participant_joined`             | Someone joined    | Logged only     |
| `participant_left`               | Someone left      | Logged only     |
| `participant_connection_aborted` | Connection failed | Logged only     |

### Track Events

| Event               | Description           | SheryMeet Usage |
| ------------------- | --------------------- | --------------- |
| `track_published`   | Media track published | Logged only     |
| `track_unpublished` | Media track removed   | Logged only     |

### Egress Events (Recording)

| Event            | Description                | SheryMeet Usage             |
| ---------------- | -------------------------- | --------------------------- |
| `egress_started` | Recording started          | Update recording status     |
| `egress_updated` | Recording status changed   | Update recording status     |
| `egress_ended`   | Recording completed/failed | Finalize recording document |

### Ingress Events

| Event             | Description             | SheryMeet Usage |
| ----------------- | ----------------------- | --------------- |
| `ingress_started` | External stream started | Not used        |
| `ingress_ended`   | External stream ended   | Not used        |

## Webhook Processing Flow

```
┌─────────────┐      POST       ┌────────────────────┐
│   LiveKit   │────────────────►│  /api/webhooks/    │
│   Server    │                 │     livekit        │
└─────────────┘                 └─────────┬──────────┘
                                          │
                                          ▼
                                ┌─────────────────────┐
                                │  Verify Signature   │
                                │  (WebhookReceiver)  │
                                └─────────┬───────────┘
                                          │
                                          ▼
                                ┌─────────────────────┐
                                │   Parse Event Type  │
                                └─────────┬───────────┘
                                          │
                    ┌─────────────────────┼─────────────────────┐
                    │                     │                     │
                    ▼                     ▼                     ▼
           ┌───────────────┐    ┌───────────────┐    ┌───────────────┐
           │ Room Events   │    │ Egress Events │    │ Other Events  │
           │ (Log only)    │    │ (Update DB)   │    │ (Log only)    │
           └───────────────┘    └───────┬───────┘    └───────────────┘
                                        │
                                        ▼
                                ┌───────────────────┐
                                │   MongoDB Update  │
                                │  (Recording Doc)  │
                                └───────────────────┘
```

## Egress Webhook Handling

The primary webhook processing in SheryMeet handles egress (recording) events:

```typescript
// Egress status codes
enum EgressStatus {
  EGRESS_STARTING = 0,
  EGRESS_ACTIVE = 1,
  EGRESS_ENDING = 2,
  EGRESS_COMPLETE = 3,
  EGRESS_FAILED = 4,
  EGRESS_ABORTED = 5,
  EGRESS_LIMIT_REACHED = 6,
}
```

### Status Mapping

```typescript
// LiveKit status → SheryMeet RecordingStatus
0 (STARTING)  → RecordingStatus.STARTING
1 (ACTIVE)    → RecordingStatus.RECORDING
2 (ENDING)    → RecordingStatus.ENDING
3 (COMPLETE)  → RecordingStatus.COMPLETED
4 (FAILED)    → RecordingStatus.FAILED
5 (ABORTED)   → RecordingStatus.ABORTED
```

### Data Extracted from Webhooks

When a recording completes, SheryMeet extracts:

| Field          | Description                                   |
| -------------- | --------------------------------------------- |
| `duration`     | Recording length (converted from nanoseconds) |
| `recordingUrl` | S3 location of the file                       |
| `s3ObjectKey`  | Filename in S3 bucket                         |
| `fileResults`  | Array of output files with sizes              |
| `error`        | Error message if recording failed             |

## Webhook Payload Examples

### egress_started

```json
{
  "event": "egress_started",
  "egressInfo": {
    "egressId": "EG_abcd1234",
    "roomId": "01HQXYZ123ABC",
    "roomName": "01HQXYZ123ABC",
    "status": 0,
    "startedAt": 1705312800000000000
  }
}
```

### egress_ended (Success)

```json
{
  "event": "egress_ended",
  "egressInfo": {
    "egressId": "EG_abcd1234",
    "roomId": "01HQXYZ123ABC",
    "status": 3,
    "startedAt": 1705312800000000000,
    "endedAt": 1705316400000000000,
    "duration": 3600000000000,
    "fileResults": [
      {
        "filename": "recordings/01HQXYZ123ABC/2024-01-15T10-00-00.mp4",
        "location": "s3://sherymeet-recordings/recordings/01HQXYZ123ABC/2024-01-15T10-00-00.mp4",
        "size": 157286400
      }
    ]
  }
}
```

### egress_ended (Failed)

```json
{
  "event": "egress_ended",
  "egressInfo": {
    "egressId": "EG_abcd1234",
    "roomId": "01HQXYZ123ABC",
    "status": 4,
    "error": "S3 upload failed: Access Denied"
  }
}
```

## Database Updates

When processing egress webhooks:

```typescript
const updateData: IRecordingUpdate = {
  recordingStatus,
  endedAt: new Date(),
};

// Add S3 results if present
if (egressInfo.fileResults?.length > 0) {
  updateData.fileResults = egressInfo.fileResults.map((f) => ({
    filename: f.filename,
    location: f.location,
    size: Number(f.size),
  }));
  updateData.recordingUrl = egressInfo.fileResults[0].location;
  updateData.s3ObjectKey = egressInfo.fileResults[0].filename;
}

// Convert nanoseconds to seconds
if (egressInfo.duration) {
  updateData.duration = Math.round(Number(egressInfo.duration) / 1_000_000_000);
}

await RecordingDao.updateRecording({ egressId }, updateData);
```

## Configuring Webhooks

### LiveKit Cloud

In the LiveKit Cloud dashboard:

1. Go to Project Settings → Webhooks
2. Add your webhook URL: `https://yourdomain.com/api/webhooks/livekit`
3. Select events to receive

### Self-Hosted LiveKit

In your `livekit.yaml`:

```yaml
webhook:
  urls:
    - https://yourdomain.com/api/webhooks/livekit
  api_key: your-api-key
```

## Error Handling

```typescript
// Webhook processing wraps everything in try-catch
try {
  // Process webhook
  return NextResponse.json({ success: true });
} catch (error) {
  logger.error("Webhook processing error", error);
  return NextResponse.json({ error: String(error) }, { status: 500 });
}
```

LiveKit will retry failed webhooks with exponential backoff.

## Best Practices

1. **Always verify signatures** in production
2. **Process webhooks idempotently** - same webhook may be delivered multiple times
3. **Respond quickly** (< 10 seconds) to avoid timeouts
4. **Log all events** for debugging
5. **Handle all egress status codes** gracefully

## Next Steps

- [Recording](./04-recording.md) - Complete recording system documentation
- [API Reference](./08-api-reference.md) - All API endpoints
