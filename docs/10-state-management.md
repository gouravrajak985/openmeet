# State Management

## Overview

SheryMeet uses [Zustand](https://github.com/pmndrs/zustand) for state management. The main store is `useMeetingStore` located at `src/store/useMeetingStore.ts`.

## Why Zustand?

| Feature        | Zustand | Redux | Context      |
| -------------- | ------- | ----- | ------------ |
| Bundle Size    | ~1KB    | ~7KB  | 0 (built-in) |
| Boilerplate    | Minimal | Heavy | Moderate     |
| DevTools       | Yes     | Yes   | Limited      |
| React 19       | Yes     | Yes   | Yes          |
| Learning Curve | Low     | High  | Low          |
| Middleware     | Yes     | Yes   | No           |

Zustand provides a simple, lightweight solution perfect for SheryMeet's needs.

## Store Structure

```typescript
interface MeetingState {
  // Local User Preferences
  username: string;
  email: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  audioDeviceId: string;
  videoDeviceId: string;

  // Meeting Connection Info
  roomId: string;
  token: string;
  isConnecting: boolean;
  isConnected: boolean;
  error: string | null;
  meetDetails: PublicMeetDetails | null;

  // Active UI Controls
  isScreenSharing: boolean;
  isHandRaised: boolean;
  activeSidebar: "chat" | "participants" | "settings" | null;
  unreadChatCount: number;
  captionsEnabled: boolean;
  chatEnabled: boolean;
  chatSlowModeSeconds: number;
  lastChatSentAt: number;

  // Layout Options
  layoutMode: "grid" | "spotlight" | "sidebar" | "presenter" | "content-first" | "pip";
  pinnedParticipantIds: string[];
  videoEnhancement: boolean;

  // Sync state from LiveKit events
  chatMessages: ChatMessage[];
  raisedHands: string[];
  transcriptions: Record<string, string>;

  // Actions
  setUsername: (name: string) => void;
  setEmail: (email: string) => void;
  // ... more actions
}
```

## State Categories

### 1. User Preferences

Persisted across sessions (via localStorage in hooks):

```typescript
{
  username: string; // Display name
  email: string; // Email address
  audioEnabled: boolean; // Mic on/off preference
  videoEnabled: boolean; // Camera on/off preference
  audioDeviceId: string; // Selected microphone
  videoDeviceId: string; // Selected camera
}
```

### 2. Connection State

Managed by `useRoomConnection` hook:

```typescript
{
  roomId: string;           // Current room ID
  token: string;            // LiveKit access token
  isConnecting: boolean;    // Currently connecting
  isConnected: boolean;     // Successfully connected
  error: string | null;     // Connection error message
  meetDetails: {            // Meeting metadata
    roomId: string;
    status: "scheduled" | "active" | "ended";
    isRecording: boolean;
    // ...
  } | null;
}
```

### 3. UI Controls

Real-time UI state:

```typescript
{
  isScreenSharing: boolean; // Screen share active
  isHandRaised: boolean; // Hand raised
  activeSidebar: "chat" | "participants" | "settings" | null; // Open panel
  unreadChatCount: number; // Unread messages
  captionsEnabled: boolean; // Captions visible
}
```

### 4. Chat Settings

Managed by host:

```typescript
{
  chatEnabled: boolean; // Chat unlocked/locked
  chatSlowModeSeconds: number; // Slow mode delay (0 = off)
  lastChatSentAt: number; // Timestamp of last message (for slow mode)
}
```

### 5. Layout Options

User preferences for video layout:

```typescript
{
  layoutMode: "grid" | "spotlight" | "sidebar" | "presenter" | "content-first" | "pip";
  pinnedParticipantIds: string[];  // Pinned participant identities
  videoEnhancement: boolean;        // WebGL video enhancement
}
```

### 6. Synced State

State synchronized with LiveKit events:

```typescript
{
  chatMessages: ChatMessage[];              // All chat messages
  raisedHands: string[];                    // Identities with raised hands
  transcriptions: Record<string, string>;   // Live transcriptions
}
```

## Actions

### User Preferences

```typescript
setUsername: (name: string) => void;
setEmail: (email: string) => void;
setAudioEnabled: (enabled: boolean) => void;
setVideoEnabled: (enabled: boolean) => void;
setAudioDeviceId: (id: string) => void;
setVideoDeviceId: (id: string) => void;
```

### Connection Management

```typescript
setMeetingInfo: (roomId: string, token: string) => void;
setConnectionStatus: (connecting: boolean, connected: boolean, error?: string | null) => void;
setMeetDetails: (details: PublicMeetDetails | null) => void;
```

### UI Toggles

```typescript
toggleScreenShare: (active?: boolean) => void;
toggleHandRaise: (active?: boolean) => void;
toggleSidebar: (panel: "chat" | "participants" | "settings" | null) => void;
toggleCamera: () => void;
toggleMicrophone: () => void;
toggleCaptions: (active?: boolean) => void;
```

### Chat Management

```typescript
addChatMessage: (msg: Omit<ChatMessage, "id" | "timestamp">) => void;
deleteChatMessage: (messageId: string) => void;
clearChat: () => void;
setChatEnabled: (enabled: boolean) => void;
setChatSlowModeSeconds: (seconds: number) => void;
setLastChatSentAt: (timestamp: number) => void;
```

### Hand Raise

```typescript
addRaisedHand: (identity: string) => void;
removeRaisedHand: (identity: string) => void;
```

### Layout

```typescript
setLayoutMode: (mode: LayoutMode) => void;
togglePinParticipant: (identity: string) => void;
clearPins: () => void;
setVideoEnhancement: (enabled: boolean) => void;
```

### Transcription

```typescript
setTranscription: (identity: string, text: string) => void;
```

### Reset

```typescript
resetMeetingStore: () => void;  // Reset all state to defaults
```

## Usage Examples

### Basic Usage

```typescript
import { useMeetingStore } from "@/store/useMeetingStore";

function Component() {
  // Subscribe to specific state
  const username = useMeetingStore((state) => state.username);
  const setUsername = useMeetingStore((state) => state.setUsername);

  return (
    <input
      value={username}
      onChange={(e) => setUsername(e.target.value)}
    />
  );
}
```

### Multiple State Values

```typescript
function Controls() {
  const { audioEnabled, videoEnabled, toggleCamera, toggleMicrophone } = useMeetingStore(
    (state) => ({
      audioEnabled: state.audioEnabled,
      videoEnabled: state.videoEnabled,
      toggleCamera: state.toggleCamera,
      toggleMicrophone: state.toggleMicrophone,
    })
  );

  return (
    <>
      <button onClick={toggleMicrophone}>{audioEnabled ? "🎤" : "🔇"}</button>
      <button onClick={toggleCamera}>{videoEnabled ? "📹" : "📷"}</button>
    </>
  );
}
```

### Outside React (in hooks)

```typescript
// Access state outside of React components
const state = useMeetingStore.getState();
const { chatEnabled, chatSlowModeSeconds } = state;

// Update state outside of React components
useMeetingStore.getState().addChatMessage({ ... });
```

### Selectors for Performance

```typescript
// Bad: Re-renders on ANY state change
const state = useMeetingStore();

// Good: Only re-renders when specific values change
const chatMessages = useMeetingStore((state) => state.chatMessages);
```

## Chat Message Persistence

Chat messages are persisted to localStorage per room:

```typescript
addChatMessage: (msg) => set((state) => {
  const newMsg: ChatMessage = {
    ...msg,
    id: Math.random().toString(36).substring(2, 9),
    timestamp: Date.now(),
  };
  const newMessages = [...state.chatMessages, newMsg];

  // Persist to localStorage
  if (state.roomId && typeof window !== "undefined") {
    try {
      localStorage.setItem(
        `chat_messages_${state.roomId}`,
        JSON.stringify(newMessages)
      );
    } catch (e) {}
  }

  return {
    chatMessages: newMessages,
    unreadChatCount: state.activeSidebar === "chat" ? 0 : state.unreadChatCount + 1,
  };
}),
```

Messages are restored when joining a room:

```typescript
setMeetingInfo: (roomId, token) => set(() => {
  let savedMessages: ChatMessage[] = [];
  if (typeof window !== "undefined") {
    try {
      const cached = localStorage.getItem(`chat_messages_${roomId}`);
      if (cached) {
        savedMessages = JSON.parse(cached);
      }
    } catch (e) {}
  }
  return { roomId, token, chatMessages: savedMessages };
}),
```

## State Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                         User Actions                             │
│  (Click buttons, type messages, change settings)                │
└─────────────────────────────────┬───────────────────────────────┘
                                  │
                                  ▼
┌─────────────────────────────────────────────────────────────────┐
│                        React Components                          │
│  (ConferenceRoom, ChatPanel, Controls, etc.)                    │
└─────────────────────────────────┬───────────────────────────────┘
                                  │
                                  │ Call store actions
                                  ▼
┌─────────────────────────────────────────────────────────────────┐
│                       useMeetingStore                            │
│                         (Zustand)                                │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐  │
│  │ User Prefs  │  │  UI State   │  │    Synced State         │  │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘  │
└─────────────────────────────────┬───────────────────────────────┘
                                  │
              ┌───────────────────┼───────────────────┐
              │                   │                   │
              ▼                   ▼                   ▼
┌─────────────────────┐  ┌───────────────┐  ┌───────────────────┐
│   Re-render         │  │  localStorage │  │   LiveKit Hooks   │
│   Components        │  │  (Persistence)│  │   (Sync w/ room)  │
└─────────────────────┘  └───────────────┘  └───────────────────┘
```

## Reset on Leave

When leaving a meeting, the store is reset:

```typescript
resetMeetingStore: () => set({
  roomId: "",
  token: "",
  isConnecting: false,
  isConnected: false,
  error: null,
  meetDetails: null,
  isScreenSharing: false,
  isHandRaised: false,
  activeSidebar: null,
  unreadChatCount: 0,
  chatMessages: [],
  raisedHands: [],
  chatEnabled: true,
  chatSlowModeSeconds: 0,
  lastChatSentAt: 0,
  captionsEnabled: false,
  transcriptions: {},
  layoutMode: "grid",
  pinnedParticipantIds: [],
  videoEnhancement: false,
}),
```

Note: User preferences (`username`, `email`, device IDs) are NOT reset, so they persist across meetings.

## Best Practices

1. **Use selectors** - Only subscribe to the state you need
2. **Avoid object returns** - Use individual selectors to prevent unnecessary re-renders
3. **Actions outside React** - Use `getState()` for async operations
4. **Keep state flat** - Avoid deeply nested objects
5. **Reset on cleanup** - Call `resetMeetingStore()` when leaving

## Next Steps

- [Client Hooks](./09-client-hooks.md) - How hooks use the store
- [Architecture](./07-architecture.md) - System overview
