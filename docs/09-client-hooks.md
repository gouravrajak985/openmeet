# Client Hooks

## Overview

SheryMeet provides custom React hooks that wrap LiveKit client SDK functionality. These hooks live in `src/hooks/media-server/`.

| Hook                   | Purpose                                  |
| ---------------------- | ---------------------------------------- |
| `useRoomConnection`    | Connect to LiveKit rooms                 |
| `useLocalMedia`        | Manage local camera/microphone           |
| `useChat`              | Send/receive chat messages and reactions |
| `useScreenShare`       | Screen sharing functionality             |
| `useParticipants`      | Track room participants                  |
| `useConnectionQuality` | Monitor connection quality               |
| `useModerationEvents`  | Handle moderation events                 |
| `useTranscribe`        | Live transcription                       |

## useRoomConnection

Manages the connection to a LiveKit room.

### Usage

```typescript
import { useRoomConnection } from "@/hooks/media-server/useRoomConnection";

function ConferenceRoom({ serverUrl, token }) {
  const room = useRoomConnection({ serverUrl, token });

  if (!room) {
    return <div>Connecting...</div>;
  }

  return <div>Connected to {room.name}</div>;
}
```

### Parameters

```typescript
interface UseRoomConnectionOptions {
  serverUrl: string; // LiveKit server URL (wss://...)
  token: string; // Access token from API
}
```

### Returns

```typescript
Room | null; // LiveKit Room instance, null while connecting
```

### Features

- Creates optimized Room instance with:
  - Adaptive streaming (adjusts quality based on viewport)
  - Dynacast (pauses video when not visible)
  - HD video capture (1080p)
  - Simulcast (multiple quality layers)
  - VP9 codec with VP8 fallback

- Handles connection events:
  - Connected
  - Disconnected
  - Reconnecting
  - Reconnected

- Syncs audio/video state with Zustand store

### Room Configuration

```typescript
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
    videoEncoding: {
      maxBitrate: 4_000_000,
      maxFramerate: 30,
      priority: "high",
    },
    simulcast: true,
    dtx: true, // Discontinuous transmission
  },
});
```

## useLocalMedia

Manages local camera and microphone for the pre-join screen.

### Usage

```typescript
import { useLocalMedia } from "@/hooks/media-server/useLocalMedia";

function PreJoinScreen() {
  const {
    videoTrack,
    audioTrack,
    videoDevices,
    audioDevices,
    isCameraPermissionDenied,
    isMicPermissionDenied,
    toggleCamera,
    toggleMicrophone,
    selectCamera,
    selectMicrophone,
  } = useLocalMedia();

  return (
    <div>
      {videoTrack && <video ref={(el) => el && videoTrack.attach(el)} />}

      <select onChange={(e) => selectCamera(e.target.value)}>
        {videoDevices.map(d => (
          <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
        ))}
      </select>

      <button onClick={toggleCamera}>Toggle Camera</button>
      <button onClick={toggleMicrophone}>Toggle Mic</button>
    </div>
  );
}
```

### Returns

```typescript
{
  videoTrack: LocalVideoTrack | null;
  audioTrack: LocalAudioTrack | null;
  videoDevices: MediaDeviceInfo[];
  audioDevices: MediaDeviceInfo[];
  isCameraPermissionDenied: boolean;
  isMicPermissionDenied: boolean;
  startPreview: () => Promise<void>;
  stopPreview: () => void;
  toggleCamera: () => void;
  toggleMicrophone: () => void;
  selectCamera: (deviceId: string) => void;
  selectMicrophone: (deviceId: string) => void;
}
```

### Features

- Loads available media devices
- Creates local video/audio tracks
- Handles permission denials gracefully
- Falls back to alternate devices if primary is busy
- Syncs with Zustand store for persistence

## useChat

Handles real-time chat and reactions using LiveKit data channels.

### Usage

```typescript
import { useChat } from "@/hooks/media-server/useChat";

function ChatPanel({ room }) {
  const { sendMessage, sendReaction, messages, raiseHand, isHandRaised } = useChat(
    room,
    (reaction) => console.log("Reaction:", reaction)
  );

  return (
    <div>
      {messages.map(msg => (
        <div key={msg.id}>{msg.senderName}: {msg.text}</div>
      ))}

      <input onKeyDown={(e) => {
        if (e.key === "Enter") sendMessage(e.target.value);
      }} />

      <button onClick={() => sendReaction("👍")}>👍</button>
      <button onClick={() => raiseHand(!isHandRaised)}>✋</button>
    </div>
  );
}
```

### Parameters

```typescript
useChat(
  room: Room | null,
  onReaction?: (reaction: MeetingReaction) => void,
  receiveEvents?: boolean  // Default: true
)
```

### Returns

```typescript
{
  sendMessage: (text: string, recipient?: "everyone" | "host") => Promise<boolean>;
  sendReaction: (emoji: ReactionEmoji) => Promise<void>;
  broadcastDeleteMessage: (messageId: string) => Promise<boolean>;
  messages: ChatMessage[];
  isHandRaised: boolean;
  raiseHand: (raised: boolean) => Promise<void>;
}
```

### Data Channel Message Types

```typescript
// Chat message
{ type: "chat", payload: { text: string, recipient: "everyone" | "host" } }

// Reaction
{ type: "reaction", payload: { emoji: string } }

// Hand raise
{ type: "hand-raise", payload: { raised: boolean } }

// Message deletion
{ type: "message-delete", payload: { messageId: string } }
```

### Features

- Respects chat lock (disabled chat)
- Enforces slow mode timing
- Host-only messages (private to host)
- Message deletion by co-hosts+
- Automatic unread count tracking

## useScreenShare

Manages screen sharing with audio support.

### Usage

```typescript
import { useScreenShare } from "@/hooks/media-server/useScreenShare";

function Controls({ room }) {
  const { isScreenSharing, toggleScreenShare, canShare } = useScreenShare(room);

  return (
    <button
      onClick={toggleScreenShare}
      disabled={!canShare}
    >
      {isScreenSharing ? "Stop Sharing" : "Share Screen"}
    </button>
  );
}
```

### Returns

```typescript
{
  isScreenSharing: boolean;
  toggleScreenShare: () => Promise<void>;
  screenSharePublication: LocalTrackPublication | null;
  canShare: boolean; // Based on permissions
}
```

### Features

- Supports system audio (Chrome 105+)
- Browser tab audio sharing
- Surface switching (change shared window)
- Handles browser "Stop sharing" button
- Permission-based visibility

### Screen Share Options

```typescript
const tracks = await room.localParticipant.createScreenTracks({
  audio: true,
  systemAudio: "include", // System audio
  selfBrowserSurface: "include", // Current tab option
  surfaceSwitching: "include", // Allow changing source
});
```

## useParticipants

Tracks all participants in the room.

### Usage

```typescript
import { useParticipants } from "@/hooks/media-server/useParticipants";

function ParticipantList({ room }) {
  const { remoteParticipants, activeSpeaker, updateKey } = useParticipants(room);

  return (
    <ul>
      {remoteParticipants.map(p => (
        <li key={p.identity}>
          {p.name} {activeSpeaker?.identity === p.identity && "🔊"}
        </li>
      ))}
    </ul>
  );
}
```

### Returns

```typescript
{
  remoteParticipants: RemoteParticipant[];
  activeSpeaker: Participant | null;
  updateKey: number;  // Increments on any change (for re-renders)
}
```

### Events Tracked

- `ParticipantConnected`
- `ParticipantDisconnected`
- `ActiveSpeakerChanged`
- `TrackSubscribed`
- `TrackUnsubscribed`
- `TrackMuted`
- `TrackUnmuted`
- `ConnectionQualityChanged`

## useConnectionQuality

Monitors connection quality for all participants.

### Usage

```typescript
import { useConnectionQuality } from "@/hooks/media-server/useConnectionQuality";

function ConnectionIndicator({ room }) {
  const connectionQuality = useConnectionQuality(room);
  const quality = room?.localParticipant?.identity
    ? connectionQuality[room.localParticipant.identity]
    : null;

  const icon = {
    excellent: "🟢",
    good: "🟡",
    poor: "🔴",
    lost: "⚫",
  }[quality || "excellent"];

  return <span>{icon}</span>;
}
```

### Returns

```typescript
Record<string, ConnectionQuality>; // participantIdentity -> quality
```

### Quality Levels

- `excellent` - Very stable connection
- `good` - Some packet loss but acceptable
- `poor` - Significant issues, may affect experience
- `lost` - Connection lost

## useModerationEvents

Handles moderation events from the server.

### Listens For

- Permission changes (canPublish, canSubscribe)
- Participant kicked events
- Room metadata changes

## useTranscribe

Handles live transcription from the server-side transcription agent.

### Usage

```typescript
import { useTranscribe } from "@/hooks/media-server/useTranscribe";

function CaptionOverlay({ room }) {
  const { transcriptions } = useTranscribe(room);

  return (
    <div className="captions">
      {Object.entries(transcriptions).map(([identity, text]) => (
        <p key={identity}>{text}</p>
      ))}
    </div>
  );
}
```

## Hook Dependencies

```
┌─────────────────────┐
│ useRoomConnection   │
└─────────┬───────────┘
          │
          │ Returns Room
          │
          ▼
┌─────────────────────────────────────────────────────┐
│                                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────┐ │
│  │ useChat      │  │useScreenShare│  │usePartici-│ │
│  │              │  │              │  │pants      │ │
│  └──────────────┘  └──────────────┘  └───────────┘ │
│                                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────┐ │
│  │useConnection │  │useModeration │  │useTranscri│ │
│  │Quality       │  │Events        │  │be         │ │
│  └──────────────┘  └──────────────┘  └───────────┘ │
│                                                      │
└─────────────────────────────────────────────────────┘
          │
          │ All sync with
          ▼
┌─────────────────────┐
│  useMeetingStore    │
│    (Zustand)        │
└─────────────────────┘
```

## Next Steps

- [State Management](./10-state-management.md) - Zustand store documentation
- [SDK Integration](./06-sdk-integration.md) - How hooks wrap LiveKit SDK
