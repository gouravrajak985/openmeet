# LiveKit SDK Integration in SheryMeet

## Overview

SheryMeet integrates LiveKit SDKs at two levels:

1. **Server-side** - Token generation, room management, recording
2. **Client-side** - Real-time media handling in the browser

## Server-Side Integration

### Token Generation

Location: `src/server/services/livekit/generate-token.ts`

SheryMeet generates LiveKit access tokens with role-based permissions:

```typescript
import { AccessToken } from "livekit-server-sdk";
import { participantGrants, isAdminRole } from "./participant-grants";

export async function generateToken({
  roomId,
  participant,
}: {
  roomId: string;
  participant: IParticipant;
}): Promise<string> {
  // Look up or create room member
  const member = await RoomMember.findOneAndUpdate(
    { roomId, identity },
    { $setOnInsert: { roomId, identity, name, email, role } },
    { upsert: true, new: true },
  );

  // Create access token
  const at = new AccessToken(apiKey, apiSecret, {
    identity: member.identity,
    metadata: JSON.stringify({
      participant: { name: member.name, email: member.email, role: member.role },
      roomId,
    }),
    name: member.name,
    ttl: config.LIVEKIT_TOKEN_TTL,
  });

  // Add grants based on role
  at.addGrant(participantGrants(roomId, member.role, isWebinar, microphoneAllowed));

  return at.toJwt();
}
```

### Permission Grants

Location: `src/server/services/livekit/participant-grants.ts`

Different roles get different LiveKit permissions:

```typescript
export function participantGrants(
  roomId: string,
  role: ParticipantRole,
  webinar: boolean,
  microphoneAllowed = false,
): VideoGrant {
  const admin = isAdminRole(role); // HOST or CO_HOST
  const panelist = role === ParticipantRole.PANELIST;

  return {
    room: roomId,
    roomJoin: true,
    roomAdmin: admin, // Only hosts can manage room
    canPublish: !webinar || admin || panelist || microphoneAllowed,
    canPublishSources:
      webinar && !admin
        ? panelist
          ? [TrackSource.MICROPHONE, TrackSource.CAMERA]
          : [TrackSource.MICROPHONE]
        : undefined,
    canSubscribe: true,
    canPublishData: true, // Everyone can chat
    canUpdateOwnMetadata: false,
  };
}
```

### Permission Matrix

| Role        | roomAdmin | canPublish                | canPublishData | canSubscribe |
| ----------- | --------- | ------------------------- | -------------- | ------------ |
| HOST        | Yes       | Yes                       | Yes            | Yes          |
| CO_HOST     | Yes       | Yes                       | Yes            | Yes          |
| PANELIST    | No        | Yes (mic+cam)             | Yes            | Yes          |
| PARTICIPANT | No        | Webinar: No, Meeting: Yes | Yes            | Yes          |

### Room Management

Location: `src/server/services/livekit/create-room.ts`

```typescript
import { RoomServiceClient, Room } from "livekit-server-sdk";

export async function createRoom(
  roomName?: string,
  maxParticipants: number = defaultMaxParticipants,
): Promise<Room> {
  const host = livekitUrl.replace("wss://", "https://");
  const roomService = new RoomServiceClient(host, apiKey, apiSecret);

  // Check if room already exists
  const existingRooms = await roomService.listRooms([roomName]);
  if (existingRooms.length > 0) {
    return existingRooms[0];
  }

  // Create new room
  return await roomService.createRoom({
    name: roomName,
    emptyTimeout: Number(roomEmptyTimeout),
    maxParticipants,
  });
}
```

### Token Verification

Location: `src/server/services/livekit/verify-room-token.ts`

Used to validate room access for API calls:

```typescript
import { TokenVerifier } from "livekit-server-sdk";

export async function verifyRoomToken(token: string, roomId: string): Promise<VerifiedRoomToken> {
  const claims = await new TokenVerifier(apiKey, apiSecret).verify(token, 0);

  // Validate token
  if (!claims.exp || claims.exp <= Date.now() / 1000) {
    throw new ApiError("Invalid or expired token", 401);
  }

  if (claims.video?.room !== roomId) {
    throw new ApiError("Token does not grant access to this room", 401);
  }

  return {
    roomAdmin: claims.video?.roomAdmin === true,
    identity: claims.sub,
    claims,
  };
}
```

## Client-Side Integration

### Room Connection Hook

Location: `src/hooks/media-server/useRoomConnection.ts`

The main hook for connecting to LiveKit rooms:

```typescript
import { Room, RoomEvent, VideoPresets } from "livekit-client";

export function useRoomConnection({ serverUrl, token }) {
  const [room, setRoom] = useState<Room | null>(null);

  useEffect(() => {
    // Create room with optimized settings
    const r = new Room({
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
        videoEncoding: {
          maxBitrate: 4_000_000,
          maxFramerate: 30,
          priority: "high",
        },
        simulcast: true,
        dtx: true, // Discontinuous transmission for audio
      },
    });

    // Set up event listeners
    r.on(RoomEvent.Connected, handleConnected);
    r.on(RoomEvent.Disconnected, handleDisconnected);
    r.on(RoomEvent.Reconnecting, handleReconnecting);
    r.on(RoomEvent.Reconnected, handleReconnected);

    // Connect
    await r.connect(serverUrl, token);
    setRoom(r);

    return () => {
      r.disconnect();
    };
  }, [serverUrl, token]);

  return room;
}
```

### Local Media Hook

Location: `src/hooks/media-server/useLocalMedia.ts`

Manages camera and microphone for the pre-join screen:

```typescript
import { createLocalVideoTrack, createLocalAudioTrack, Room, VideoPresets } from "livekit-client";

export function useLocalMedia() {
  const [videoTrack, setVideoTrack] = useState<LocalVideoTrack | null>(null);
  const [audioTrack, setAudioTrack] = useState<LocalAudioTrack | null>(null);

  // Load available devices
  const loadDevices = useCallback(async () => {
    const vDevices = await Room.getLocalDevices("videoinput");
    const aDevices = await Room.getLocalDevices("audioinput");
    setVideoDevices(vDevices);
    setAudioDevices(aDevices);
  }, []);

  // Sync camera track with state
  useEffect(() => {
    if (videoEnabled) {
      const track = await createLocalVideoTrack({
        deviceId: videoDeviceId ? { exact: videoDeviceId } : undefined,
        resolution: VideoPresets.h1080.resolution,
      });
      setVideoTrack(track);
    } else {
      videoTrack?.stop();
      setVideoTrack(null);
    }
  }, [videoEnabled, videoDeviceId]);

  return {
    videoTrack,
    audioTrack,
    videoDevices,
    audioDevices,
    toggleCamera,
    toggleMicrophone,
  };
}
```

### Screen Share Hook

Location: `src/hooks/media-server/useScreenShare.ts`

```typescript
import { Room, RoomEvent, LocalTrackPublication, Track } from "livekit-client";

export function useScreenShare(room: Room | null) {
  const startScreenShare = useCallback(async () => {
    // Use createScreenTracks for proper audio support
    const tracks = await room.localParticipant.createScreenTracks({
      audio: true,
      systemAudio: "include", // Chrome 105+ system audio
      selfBrowserSurface: "include", // Include current tab option
      surfaceSwitching: "include",
    });

    // Publish all tracks (video and audio if selected)
    for (const track of tracks) {
      await room.localParticipant.publishTrack(track);
    }
  }, [room]);

  const stopScreenShare = useCallback(async () => {
    await room.localParticipant.setScreenShareEnabled(false);
  }, [room]);

  return { startScreenShare, stopScreenShare };
}
```

### Chat Hook (Data Channels)

Location: `src/hooks/media-server/useChat.ts`

Uses LiveKit's data channels for real-time messaging:

```typescript
export function useChat(room: Room | null) {
  const sendData = useCallback(
    async (type: string, payload: unknown) => {
      const encoder = new TextEncoder();
      const data = encoder.encode(
        JSON.stringify({
          type,
          payload,
          senderName: room.localParticipant.name,
          senderIdentity: room.localParticipant.identity,
        }),
      );

      await room.localParticipant.publishData(data, { reliable: true });
    },
    [room],
  );

  const sendMessage = useCallback(
    async (text: string) => {
      await sendData("chat", { text });
      addChatMessage({ senderName: room.localParticipant.name, text });
    },
    [sendData],
  );

  // Receive messages
  useEffect(() => {
    const handleDataReceived = (payload: Uint8Array, participant?: Participant) => {
      const decoder = new TextDecoder();
      const data = JSON.parse(decoder.decode(payload));

      if (data.type === "chat") {
        addChatMessage({
          senderName: participant?.name || "Anonymous",
          text: data.payload.text,
        });
      } else if (data.type === "reaction") {
        onReaction({ emoji: data.payload.emoji, senderName: participant?.name });
      }
    };

    room.on(RoomEvent.DataReceived, handleDataReceived);
    return () => room.off(RoomEvent.DataReceived, handleDataReceived);
  }, [room]);

  return { sendMessage, sendReaction };
}
```

## Integration Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                         SheryMeet                                │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │                    Server (Node.js)                      │    │
│  ├─────────────────────────────────────────────────────────┤    │
│  │                                                          │    │
│  │  ┌─────────────────┐    ┌─────────────────────────────┐ │    │
│  │  │ generate-token  │    │      livekit-server-sdk     │ │    │
│  │  │     .ts         │───►│  - AccessToken              │ │    │
│  │  └─────────────────┘    │  - RoomServiceClient        │ │    │
│  │                         │  - EgressClient             │ │    │
│  │  ┌─────────────────┐    │  - WebhookReceiver          │ │    │
│  │  │   create-room   │───►│  - TokenVerifier            │ │    │
│  │  │     .ts         │    └─────────────────────────────┘ │    │
│  │  └─────────────────┘                                     │    │
│  │                                                          │    │
│  │  ┌─────────────────┐                                     │    │
│  │  │    egress.ts    │                                     │    │
│  │  │  (recording)    │                                     │    │
│  │  └─────────────────┘                                     │    │
│  └─────────────────────────────────────────────────────────┘    │
│                              │                                   │
│                              │ Token                             │
│                              ▼                                   │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │                    Client (React)                        │    │
│  ├─────────────────────────────────────────────────────────┤    │
│  │                                                          │    │
│  │  ┌─────────────────┐    ┌─────────────────────────────┐ │    │
│  │  │ useRoomConnection│───►│       livekit-client       │ │    │
│  │  │     .ts         │    │  - Room                     │ │    │
│  │  └─────────────────┘    │  - Participant              │ │    │
│  │                         │  - Track                     │ │    │
│  │  ┌─────────────────┐    │  - createLocalVideoTrack    │ │    │
│  │  │  useLocalMedia  │───►│  - createLocalAudioTrack    │ │    │
│  │  │     .ts         │    └─────────────────────────────┘ │    │
│  │  └─────────────────┘                                     │    │
│  │                                                          │    │
│  │  ┌─────────────────┐    ┌─────────────────────────────┐ │    │
│  │  │   useChat.ts    │───►│      Data Channels          │ │    │
│  │  └─────────────────┘    └─────────────────────────────┘ │    │
│  │                                                          │    │
│  │  ┌─────────────────┐                                     │    │
│  │  │useScreenShare.ts│                                     │    │
│  │  └─────────────────┘                                     │    │
│  └─────────────────────────────────────────────────────────┘    │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## Key Integration Points

| Feature      | Client SDK                         | Server SDK               |
| ------------ | ---------------------------------- | ------------------------ |
| Join Room    | `Room.connect()`                   | `AccessToken` generation |
| Camera/Mic   | `createLocalVideoTrack/AudioTrack` | -                        |
| Screen Share | `createScreenTracks()`             | -                        |
| Chat         | `publishData()`                    | -                        |
| Recording    | -                                  | `EgressClient`           |
| Room Mgmt    | -                                  | `RoomServiceClient`      |
| Webhooks     | -                                  | `WebhookReceiver`        |

## Next Steps

- [Architecture Overview](./07-architecture.md) - Complete system architecture
- [Client Hooks](./09-client-hooks.md) - Detailed hook documentation
