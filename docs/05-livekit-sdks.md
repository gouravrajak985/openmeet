# LiveKit SDKs

## Overview

LiveKit provides two types of SDKs:

1. **Client SDKs** - For browser/mobile apps to connect to rooms
2. **Server SDKs** - For backend services to manage rooms and generate tokens

SheryMeet uses both:

- `livekit-client` (v2.19.0) - Browser client
- `livekit-server-sdk` (v2.19.0) - Node.js server

## Client SDK (livekit-client)

### Installation

```bash
npm install livekit-client
```

### Core Classes

| Class               | Purpose                   | SheryMeet Usage         |
| ------------------- | ------------------------- | ----------------------- |
| `Room`              | Represents a LiveKit room | Main connection handler |
| `Participant`       | A user in the room        | Track participants      |
| `LocalParticipant`  | The current user          | Manage own media        |
| `RemoteParticipant` | Other users               | Display their media     |
| `Track`             | Audio/video stream        | Media rendering         |
| `LocalTrack`        | Local media track         | Camera/mic control      |

### Room Class

```typescript
import { Room, RoomEvent, VideoPresets } from "livekit-client";

// Create a room instance
const room = new Room({
  adaptiveStream: {
    pixelDensity: 3,
    pauseVideoInBackground: true,
  },
  dynacast: true,
  videoCaptureDefaults: {
    resolution: VideoPresets.h1080.resolution,
    facingMode: "user",
  },
  publishDefaults: {
    videoSimulcastLayers: [VideoPresets.h1080, VideoPresets.h720, VideoPresets.h360],
    videoCodec: "vp9",
    backupCodec: { codec: "vp8" },
  },
});

// Connect to the room
await room.connect(serverUrl, token);

// Disconnect
room.disconnect();
```

### Room Events

```typescript
import { RoomEvent } from "livekit-client";

room.on(RoomEvent.Connected, () => {
  console.log("Connected to room");
});

room.on(RoomEvent.Disconnected, () => {
  console.log("Disconnected from room");
});

room.on(RoomEvent.Reconnecting, () => {
  console.log("Connection lost, reconnecting...");
});

room.on(RoomEvent.Reconnected, () => {
  console.log("Reconnected successfully");
});

room.on(RoomEvent.ParticipantConnected, (participant) => {
  console.log("Participant joined:", participant.identity);
});

room.on(RoomEvent.ParticipantDisconnected, (participant) => {
  console.log("Participant left:", participant.identity);
});

room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
  console.log("Track received:", track.kind);
});

room.on(RoomEvent.DataReceived, (payload, participant) => {
  // Handle chat messages, reactions, etc.
});
```

### Local Participant

```typescript
const localParticipant = room.localParticipant;

// Enable/disable camera
await localParticipant.setCameraEnabled(true);
await localParticipant.setCameraEnabled(false);

// Enable/disable microphone
await localParticipant.setMicrophoneEnabled(true);
await localParticipant.setMicrophoneEnabled(false);

// Share screen
const tracks = await localParticipant.createScreenTracks({
  audio: true,
  systemAudio: "include",
});
for (const track of tracks) {
  await localParticipant.publishTrack(track);
}

// Send data (chat, reactions)
const encoder = new TextEncoder();
const data = encoder.encode(JSON.stringify({ type: "chat", text: "Hello!" }));
await localParticipant.publishData(data, { reliable: true });
```

### Track Management

```typescript
import { Track, createLocalVideoTrack, createLocalAudioTrack } from "livekit-client";

// Create local video track
const videoTrack = await createLocalVideoTrack({
  deviceId: selectedCameraId,
  resolution: VideoPresets.h1080.resolution,
});

// Create local audio track
const audioTrack = await createLocalAudioTrack({
  deviceId: selectedMicrophoneId,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
});

// Attach track to video element
const videoElement = document.getElementById("video");
videoTrack.attach(videoElement);

// Detach track
videoTrack.detach(videoElement);

// Stop track
videoTrack.stop();
```

### Device Selection

```typescript
import { Room } from "livekit-client";

// Get available devices
const videoDevices = await Room.getLocalDevices("videoinput");
const audioDevices = await Room.getLocalDevices("audioinput");

// videoDevices = [
//   { deviceId: "abc123", label: "HD Webcam", kind: "videoinput" },
//   { deviceId: "def456", label: "OBS Virtual Camera", kind: "videoinput" }
// ]
```

## Server SDK (livekit-server-sdk)

### Installation

```bash
npm install livekit-server-sdk
```

### Core Classes

| Class               | Purpose                     | SheryMeet Usage       |
| ------------------- | --------------------------- | --------------------- |
| `AccessToken`       | Generate participant tokens | Authentication        |
| `RoomServiceClient` | Room CRUD operations        | Create/delete rooms   |
| `EgressClient`      | Recording management        | Start/stop recordings |
| `WebhookReceiver`   | Validate webhooks           | Process events        |
| `TokenVerifier`     | Verify tokens               | Validate room access  |

### AccessToken (Token Generation)

```typescript
import { AccessToken } from "livekit-server-sdk";

const at = new AccessToken(apiKey, apiSecret, {
  identity: participantIdentity,
  name: participantName,
  metadata: JSON.stringify({
    participant: { name, email, role },
  }),
  ttl: 86400, // 24 hours
});

at.addGrant({
  room: roomId,
  roomJoin: true,
  roomAdmin: isHost,
  canPublish: true,
  canSubscribe: true,
  canPublishData: true,
});

const token = await at.toJwt();
```

### RoomServiceClient (Room Management)

```typescript
import { RoomServiceClient } from "livekit-server-sdk";

const host = livekitUrl.replace("wss://", "https://");
const client = new RoomServiceClient(host, apiKey, apiSecret);

// Create room
const room = await client.createRoom({
  name: roomId,
  emptyTimeout: 300,
  maxParticipants: 100,
});

// List rooms
const rooms = await client.listRooms([roomName]);

// Delete room
await client.deleteRoom(roomName);

// Update room metadata
await client.updateRoomMetadata(
  roomId,
  JSON.stringify({
    chatEnabled: true,
    slowModeSeconds: 0,
  }),
);

// Get participant
const participant = await client.getParticipant(roomId, identity);

// Update participant permissions
await client.updateParticipant(roomId, identity, undefined, {
  canPublish: true,
  canPublishSources: [TrackSource.MICROPHONE],
});
```

### EgressClient (Recording)

```typescript
import { EgressClient, EncodedFileOutput, S3Upload, EncodingOptions } from "livekit-server-sdk";

const client = new EgressClient(host, apiKey, apiSecret);

// Start room composite egress
const egressInfo = await client.startRoomCompositeEgress(
  roomId,
  new EncodedFileOutput({
    filepath: "recordings/room123/recording.mp4",
    output: {
      case: "s3",
      value: new S3Upload({
        accessKey: awsAccessKey,
        secret: awsSecretKey,
        region: "us-east-1",
        bucket: "my-bucket",
      }),
    },
  }),
  {
    layout: "speaker",
    encodingOptions: new EncodingOptions({
      width: 1920,
      height: 1080,
      framerate: 30,
    }),
  },
);

// List egresses
const egresses = await client.listEgress({ roomName: roomId });

// Stop egress
await client.stopEgress(egressId);
```

### WebhookReceiver (Webhook Validation)

```typescript
import { WebhookReceiver } from "livekit-server-sdk";

const receiver = new WebhookReceiver(apiKey, apiSecret);

// Validate and parse webhook
const event = await receiver.receive(bodyText, authorizationHeader);

// event.event = "egress_ended"
// event.egressInfo = { ... }
```

### TokenVerifier (Token Validation)

```typescript
import { TokenVerifier } from "livekit-server-sdk";

const verifier = new TokenVerifier(apiKey, apiSecret);
const claims = await verifier.verify(token, 0);

// claims.sub = participant identity
// claims.video.room = room name
// claims.video.roomAdmin = true/false
// claims.exp = expiration timestamp
```

## Video Presets

```typescript
import { VideoPresets } from "livekit-client";

VideoPresets.h1080; // 1920x1080
VideoPresets.h720; // 1280x720
VideoPresets.h540; // 960x540
VideoPresets.h360; // 640x360
VideoPresets.h180; // 320x180
```

## Connection Quality

```typescript
import { ConnectionQuality } from "livekit-client";

participant.connectionQuality; // "excellent" | "good" | "poor" | "lost"
```

## Track Sources

```typescript
import { Track } from "livekit-client";

Track.Source.Camera; // Camera video
Track.Source.Microphone; // Microphone audio
Track.Source.ScreenShare; // Screen video
Track.Source.ScreenShareAudio; // Screen audio
```

## Simulcast

SheryMeet enables simulcast for adaptive streaming:

```typescript
const room = new Room({
  publishDefaults: {
    simulcast: true,
    videoSimulcastLayers: [
      VideoPresets.h1080, // High quality
      VideoPresets.h720, // Medium quality
      VideoPresets.h360, // Low quality
    ],
  },
});
```

This allows LiveKit to send different quality levels, and receivers can adapt based on their bandwidth.

## Next Steps

- [SDK Integration](./06-sdk-integration.md) - How SheryMeet integrates these SDKs
- [Client Hooks](./09-client-hooks.md) - React hooks wrapping the client SDK
