# SheryMeet API Reference

## Overview

SheryMeet exposes three types of APIs:

| Type       | Base Path        | Authentication         | Purpose               |
| ---------- | ---------------- | ---------------------- | --------------------- |
| Public API | `/api/v1/`       | HMAC Signature         | Meeting management    |
| Server API | `/api/server/`   | Room Token (JWT)       | In-meeting operations |
| Webhooks   | `/api/webhooks/` | Signature Verification | Event notifications   |

## Public API (v1)

### Authentication

All Public API requests require HMAC-SHA256 authentication:

```
Authorization: Bearer {apiKey}:{timestamp}:{signature}
```

Where `signature = HMAC-SHA256(apiSecret, timestamp + method + path + body)`

### Create Webinar/Meeting

```
POST /api/v1/webinars/create
```

**Request Body:**

```json
{
  "passcode": "optional-passcode",
  "isRecording": true,
  "isTranscription": false
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "webinarId": "01HQXYZ123ABC",
    "startUrl": "https://yourdomain.com/meet/01HQXYZ123ABC#token=eyJ...",
    "registrationUrl": ""
  },
  "message": "Webinar generated successfully"
}
```

### Get Webinar Details

```
GET /api/v1/webinars/{webinarId}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "roomId": "01HQXYZ123ABC",
    "roomCode": "01HQXYZ123ABC",
    "status": "scheduled",
    "type": "webinar",
    "isRecording": true,
    "isTranscription": false,
    "hasPasscode": true,
    "startedAt": null,
    "endedAt": null
  }
}
```

### Register Participant

```
POST /api/v1/webinars/{webinarId}/registrants
```

**Request Body:**

```json
{
  "name": "John Doe",
  "email": "john@example.com",
  "passcode": "optional-if-set"
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "joinUrl": "https://yourdomain.com/meet/01HQXYZ123ABC#token=eyJ..."
  }
}
```

### End Webinar

```
POST /api/v1/webinars/end
```

**Request Body:**

```json
{
  "webinarId": "01HQXYZ123ABC"
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "roomId": "01HQXYZ123ABC",
    "status": "ended"
  }
}
```

## Server API (Session Operations)

### Authentication

All Server API requests require a LiveKit room token:

```
Authorization: Bearer {roomToken}
```

### Get Meeting Details

```
GET /api/server/{sessionId}/details
```

**Query Parameters:**

- `token` - Room token (required)

**Response:**

```json
{
  "success": true,
  "data": {
    "roomId": "01HQXYZ123ABC",
    "roomCode": "01HQXYZ123ABC",
    "status": "active",
    "type": "webinar",
    "isRecording": true,
    "isTranscription": false,
    "hasPasscode": true,
    "startedAt": "2024-01-15T10:00:00.000Z",
    "endedAt": null
  }
}
```

### Start Meeting

```
POST /api/server/{sessionId}/start
```

**Request Body:**

```json
{
  "roomId": "01HQXYZ123ABC",
  "token": "eyJ..."
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "status": "active",
    "isRecording": true
  }
}
```

**Notes:**

- Only the host can start a meeting
- Creates the room on LiveKit server
- Starts auto-recording if enabled

### End Meeting

```
POST /api/server/{sessionId}/end
```

**Request Body:**

```json
{
  "roomId": "01HQXYZ123ABC",
  "token": "eyJ..."
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "roomId": "01HQXYZ123ABC",
    "status": "ended"
  }
}
```

**Notes:**

- Only the host can end a meeting
- Stops all active recordings
- Deletes the room from LiveKit server

### Verify Token

```
POST /api/server/{sessionId}/verify-token
```

**Request Body:**

```json
{
  "roomId": "01HQXYZ123ABC",
  "token": "eyJ..."
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "valid": true,
    "identity": "abc123def456",
    "roomAdmin": true
  }
}
```

## Recording API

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
    "egressId": "EG_abc123",
    "status": "recording"
  }
}
```

### Start Recording

```
POST /api/server/{sessionId}/recording
Authorization: Bearer {roomToken}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "isRecording": true,
    "egressId": "EG_abc123",
    "status": "recording"
  }
}
```

### Stop Recording

```
DELETE /api/server/{sessionId}/recording
Authorization: Bearer {roomToken}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "isRecording": false,
    "egressId": "EG_abc123",
    "status": "completed"
  }
}
```

## Chat Control API

### Lock/Unlock Chat

```
POST /api/server/{sessionId}/chat-lock
Authorization: Bearer {roomToken}
Content-Type: application/json

{
  "chatEnabled": false
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "chatEnabled": false
  }
}
```

### Set Slow Mode

```
POST /api/server/{sessionId}/chat-slow-mode
Authorization: Bearer {roomToken}
Content-Type: application/json

{
  "slowModeSeconds": 10
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "slowModeSeconds": 10
  }
}
```

## Participant Moderation API

### Grant Microphone Access

```
POST /api/server/{sessionId}/participants/microphone
Authorization: Bearer {roomToken}
Content-Type: application/json

{
  "participantIdentity": "abc123def456",
  "allow": true
}
```

### Grant Chat Access

```
POST /api/server/{sessionId}/participants/chat
Authorization: Bearer {roomToken}
Content-Type: application/json

{
  "participantIdentity": "abc123def456",
  "allow": true
}
```

### Promote to Co-host

```
POST /api/server/{sessionId}/participants/cohost
Authorization: Bearer {roomToken}
Content-Type: application/json

{
  "participantIdentity": "abc123def456",
  "promote": true
}
```

### Promote to Panelist

```
POST /api/server/{sessionId}/participants/panel
Authorization: Bearer {roomToken}
Content-Type: application/json

{
  "participantIdentity": "abc123def456",
  "promote": true
}
```

## Webhook Events

### Endpoint

```
POST /api/webhooks/livekit
```

### Supported Events

| Event                | Description                |
| -------------------- | -------------------------- |
| `room_started`       | Room created on LiveKit    |
| `room_finished`      | Room closed                |
| `participant_joined` | Participant connected      |
| `participant_left`   | Participant disconnected   |
| `egress_started`     | Recording started          |
| `egress_updated`     | Recording status changed   |
| `egress_ended`       | Recording completed/failed |

### Egress Webhook Payload

```json
{
  "event": "egress_ended",
  "egressInfo": {
    "egressId": "EG_abc123",
    "roomId": "01HQXYZ123ABC",
    "roomName": "01HQXYZ123ABC",
    "status": 3,
    "startedAt": 1705312800000000000,
    "endedAt": 1705316400000000000,
    "duration": 3600000000000,
    "fileResults": [
      {
        "filename": "recordings/01HQXYZ123ABC/2024-01-15.mp4",
        "location": "s3://bucket/recordings/01HQXYZ123ABC/2024-01-15.mp4",
        "size": 157286400
      }
    ]
  }
}
```

## Error Responses

All endpoints return errors in this format:

```json
{
  "success": false,
  "error": "Error message",
  "code": "ERROR_CODE"
}
```

### Common Error Codes

| Code | HTTP Status       | Description                              |
| ---- | ----------------- | ---------------------------------------- |
| 400  | Bad Request       | Invalid request body                     |
| 401  | Unauthorized      | Invalid or expired token                 |
| 403  | Forbidden         | Insufficient permissions                 |
| 404  | Not Found         | Resource not found                       |
| 409  | Conflict          | State conflict (e.g., already recording) |
| 429  | Too Many Requests | Rate limit exceeded                      |
| 500  | Server Error      | Internal error                           |

## Rate Limits

| Endpoint        | Limit                      |
| --------------- | -------------------------- |
| Public API      | 100 requests/minute        |
| Server API      | 200 requests/minute        |
| Chat operations | 20 changes/minute per room |

## Next Steps

- [Client Hooks](./09-client-hooks.md) - Frontend integration
- [Architecture](./07-architecture.md) - System overview
