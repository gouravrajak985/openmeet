# SheryMeet Architecture Overview

## System Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│                              Internet                                      │
└──────────────────────────────────┬───────────────────────────────────────┘
                                   │
                    ┌──────────────┴──────────────┐
                    │                             │
                    ▼                             ▼
        ┌───────────────────┐         ┌───────────────────┐
        │   API Clients     │         │   Browser Users   │
        │ (Create Meetings) │         │  (Join Meetings)  │
        └─────────┬─────────┘         └─────────┬─────────┘
                  │                             │
                  │ HMAC Auth                   │ Room Token
                  │                             │
                  ▼                             ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                           SheryMeet Server                               │
│                        (Next.js 16 + Node.js)                           │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │                         API Layer                                │    │
│  ├─────────────────────────────────────────────────────────────────┤    │
│  │                                                                  │    │
│  │  /api/v1/webinars/*     │  Public API (HMAC authenticated)     │    │
│  │  ├── create             │  Create meetings                      │    │
│  │  ├── [id]               │  Get meeting details                  │    │
│  │  ├── [id]/registrants   │  Manage registrants                   │    │
│  │  └── end                │  End meetings                         │    │
│  │                                                                  │    │
│  │  /api/server/[sessionId]/* │  Room Operations (Token auth)     │    │
│  │  ├── start              │  Start meeting                        │    │
│  │  ├── end                │  End meeting                          │    │
│  │  ├── details            │  Get meeting info                     │    │
│  │  ├── recording          │  Start/stop recording                 │    │
│  │  ├── chat-lock          │  Enable/disable chat                  │    │
│  │  ├── chat-slow-mode     │  Set slow mode                        │    │
│  │  └── participants/*     │  Participant moderation               │    │
│  │                                                                  │    │
│  │  /api/webhooks/livekit  │  LiveKit webhooks                     │    │
│  │                                                                  │    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │                       Service Layer                              │    │
│  ├─────────────────────────────────────────────────────────────────┤    │
│  │                                                                  │    │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐   │    │
│  │  │   LiveKit    │  │   Webinar    │  │      Server          │   │    │
│  │  │  Services    │  │  Services    │  │     Services         │   │    │
│  │  ├──────────────┤  ├──────────────┤  ├──────────────────────┤   │    │
│  │  │ create-room  │  │ create       │  │ startSession         │   │    │
│  │  │ delete-room  │  │ end          │  │ endSession           │   │    │
│  │  │ generate-    │  │ getDetails   │  │ getSessionDetails    │   │    │
│  │  │   token      │  │              │  │                      │   │    │
│  │  │ verify-token │  │              │  │                      │   │    │
│  │  │ egress       │  │              │  │                      │   │    │
│  │  │ participant- │  │              │  │                      │   │    │
│  │  │   grants     │  │              │  │                      │   │    │
│  │  └──────────────┘  └──────────────┘  └──────────────────────┘   │    │
│  │                                                                  │    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │                       Data Access Layer                          │    │
│  ├─────────────────────────────────────────────────────────────────┤    │
│  │  ConferenceRoomDao │ RecordingDao │ RoomMemberDao │ ApiClientDao │    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │
              ┌──────────────────────┼──────────────────────┐
              │                      │                      │
              ▼                      ▼                      ▼
   ┌───────────────────┐  ┌───────────────────┐  ┌───────────────────┐
   │     MongoDB       │  │  LiveKit Server   │  │      AWS S3       │
   │    (Mongoose)     │  │    (WebRTC)       │  │   (Recordings)    │
   ├───────────────────┤  ├───────────────────┤  ├───────────────────┤
   │ - ConferenceRoom  │  │ - Room management │  │ - MP4 files       │
   │ - Recording       │  │ - Media routing   │  │ - Organized by    │
   │ - RoomMember      │  │ - Egress/Ingress  │  │   roomId          │
   │ - ApiClient       │  │ - Webhooks        │  │                   │
   │ - Audit           │  │                   │  │                   │
   └───────────────────┘  └───────────────────┘  └───────────────────┘
```

## Directory Structure

```
sherymeet/
├── src/
│   ├── app/                      # Next.js App Router
│   │   ├── api/                  # API Routes
│   │   │   ├── health/           # Health check
│   │   │   ├── server/           # Room operations
│   │   │   ├── v1/               # Public API
│   │   │   └── webhooks/         # LiveKit webhooks
│   │   ├── meet/                 # Meeting pages
│   │   └── layout.tsx            # Root layout
│   │
│   ├── components/               # React Components
│   │   └── meet/                 # Meeting components
│   │       ├── ConferenceRoom.tsx
│   │       ├── PreJoinScreen.tsx
│   │       ├── ChatPanel.tsx
│   │       ├── ParticipantsPanel.tsx
│   │       ├── SettingsPanel.tsx
│   │       └── layout/           # Video layout components
│   │           ├── LayoutManager.tsx
│   │           ├── ScreenShareTile.tsx
│   │           └── ParticipantTile.tsx
│   │
│   ├── hooks/                    # React Hooks
│   │   └── media-server/         # LiveKit integration hooks
│   │       ├── useRoomConnection.ts
│   │       ├── useLocalMedia.ts
│   │       ├── useChat.ts
│   │       ├── useScreenShare.ts
│   │       └── useParticipants.ts
│   │
│   ├── server/                   # Server-side code
│   │   ├── dao/                  # Data Access Objects
│   │   ├── middleware/           # API Middleware
│   │   ├── models/               # Mongoose Models
│   │   ├── services/             # Business Logic
│   │   │   ├── livekit/          # LiveKit SDK wrappers
│   │   │   ├── server/           # Meeting operations
│   │   │   └── webinar/          # Webinar operations
│   │   ├── types/                # TypeScript types
│   │   ├── utils/                # Utilities
│   │   └── validator/            # Zod schemas
│   │
│   ├── store/                    # Zustand Store
│   │   └── useMeetingStore.ts
│   │
│   ├── lib/                      # Shared utilities
│   └── types/                    # Shared types
│
├── packages/
│   └── shery-meet-sdk/           # Embeddable SDK
│
└── public/
    └── sdk/                      # Built SDK files
```

## Data Flow

### 1. Meeting Creation Flow

```
┌──────────────┐     POST /api/v1/webinars/create     ┌──────────────┐
│  API Client  │─────────────────────────────────────►│   SheryMeet  │
│              │     (HMAC Authentication)            │    Server    │
└──────────────┘                                      └──────┬───────┘
                                                             │
                     ┌───────────────────────────────────────┘
                     │
                     ▼
          ┌─────────────────────┐
          │   1. Validate HMAC  │
          │   2. Create room in │
          │      MongoDB        │
          │   3. Generate host  │
          │      token          │
          │   4. Return URLs    │
          └─────────────────────┘
                     │
                     ▼
         { webinarId, startUrl, registrationUrl }
```

### 2. Joining a Meeting Flow

```
┌──────────────┐                                      ┌──────────────┐
│   Browser    │     1. Navigate to /meet/{roomId}    │   SheryMeet  │
│              │─────────────────────────────────────►│    Server    │
└──────────────┘                                      └──────┬───────┘
       │                                                     │
       │                                                     ▼
       │                                          ┌─────────────────────┐
       │                                          │ 2. Fetch meeting    │
       │                                          │    details          │
       │                                          │ 3. Validate token   │
       │                                          │ 4. Return React app │
       │                                          └─────────────────────┘
       │
       │     5. React app connects to LiveKit
       │
       ▼
┌──────────────┐                                      ┌──────────────┐
│   Browser    │     WebSocket + WebRTC               │   LiveKit    │
│  (livekit-   │◄────────────────────────────────────►│   Server     │
│   client)    │                                      │              │
└──────────────┘                                      └──────────────┘
```

### 3. Recording Flow

```
┌──────────────┐     POST /api/server/{id}/recording  ┌──────────────┐
│    Host      │─────────────────────────────────────►│   SheryMeet  │
│   Browser    │     (Token Authentication)           │    Server    │
└──────────────┘                                      └──────┬───────┘
                                                             │
                     ┌───────────────────────────────────────┘
                     │
                     ▼
          ┌─────────────────────┐
          │  1. Verify token    │
          │  2. Start egress    │──────┐
          │  3. Create recording│      │
          │     document        │      │
          └─────────────────────┘      │
                                       │
                                       ▼
                              ┌──────────────┐
                              │   LiveKit    │
                              │   Egress     │
                              └──────┬───────┘
                                     │
                     ┌───────────────┴───────────────┐
                     │                               │
                     ▼                               ▼
              ┌──────────────┐              ┌──────────────┐
              │    AWS S3    │              │   Webhook    │
              │  (MP4 file)  │              │  to Server   │
              └──────────────┘              └──────────────┘
                                                   │
                                                   ▼
                                          ┌──────────────┐
                                          │   Update     │
                                          │   MongoDB    │
                                          └──────────────┘
```

## Component Architecture

### Frontend Components

```
┌─────────────────────────────────────────────────────────────────┐
│                         MeetPage                                 │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │                    PreJoinScreen                          │  │
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────────┐    │  │
│  │  │ Video       │  │ Device      │  │ Join Button     │    │  │
│  │  │ Preview     │  │ Selectors   │  │                 │    │  │
│  │  └─────────────┘  └─────────────┘  └─────────────────┘    │  │
│  └───────────────────────────────────────────────────────────┘  │
│                              │                                   │
│                              │ After joining                     │
│                              ▼                                   │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │                    ConferenceRoom                         │  │
│  ├───────────────────────────────────────────────────────────┤  │
│  │                                                            │  │
│  │  ┌─────────────────────────────────────────────────────┐  │  │
│  │  │                    Header                            │  │  │
│  │  │  Meeting Title │ Timer │ Recording │ Connection      │  │  │
│  │  └─────────────────────────────────────────────────────┘  │  │
│  │                                                            │  │
│  │  ┌────────────────────────────┐  ┌─────────────────────┐  │  │
│  │  │      LayoutManager         │  │   Sidebar Panel     │  │  │
│  │  │  ┌──────────────────────┐  │  │  ┌───────────────┐  │  │  │
│  │  │  │  ParticipantTile(s)  │  │  │  │ ChatPanel     │  │  │  │
│  │  │  │  ScreenShareTile     │  │  │  │ Participants  │  │  │  │
│  │  │  └──────────────────────┘  │  │  │ Settings      │  │  │  │
│  │  └────────────────────────────┘  │  └───────────────┘  │  │  │
│  │                                   └─────────────────────┘  │  │
│  │  ┌─────────────────────────────────────────────────────┐  │  │
│  │  │                   Control Bar                        │  │  │
│  │  │  Mic │ Camera │ Screen │ Chat │ Participants │ Leave │  │  │
│  │  └─────────────────────────────────────────────────────┘  │  │
│  │                                                            │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## Database Schema

### ConferenceRoom

```typescript
{
  _id: ObjectId,
  roomId: string,           // Unique ULID
  roomCode: string,         // Same as roomId
  status: "scheduled" | "active" | "ended",
  type: "webinar" | "meeting",
  passcode: string | null,  // Bcrypt hash
  isRecording: boolean,
  isTranscription: boolean,
  startedAt: Date | null,
  endedAt: Date | null,
  createdAt: Date,
  updatedAt: Date,
}
```

### Recording

```typescript
{
  _id: ObjectId,
  conferenceRoomId: string,
  roomId: string,
  egressId: string,
  recordingStatus: "starting" | "recording" | "ending" | "completed" | "failed" | "aborted",
  startedAt: Date,
  endedAt: Date | null,
  duration: number | null,  // Seconds
  s3Bucket: string,
  s3Region: string,
  s3ObjectKey: string,
  recordingUrl: string | null,
  fileResults: Array<{ filename, location, size }>,
  error: { code, message } | null,
}
```

### RoomMember

```typescript
{
  _id: ObjectId,
  roomId: string,
  identity: string,         // Deterministic hash
  name: string,
  email: string | null,
  role: "host" | "co_host" | "panelist" | "participant",
  microphoneAllowed: boolean,
  chatAllowed: boolean,
  lockUntil: Date,          // For permission changes
}
```

## Security

### API Authentication

1. **Public API** (`/api/v1/*`) - HMAC-SHA256 signed requests
2. **Server API** (`/api/server/*`) - LiveKit JWT tokens
3. **Webhooks** - LiveKit signature verification

### Token Security

- Tokens contain participant identity and permissions
- Server verifies tokens before allowing operations
- Tokens expire after configured TTL (default: 24 hours)

### Permission Enforcement

- Role-based access control (HOST > CO_HOST > PANELIST > PARTICIPANT)
- LiveKit enforces media permissions via token grants
- Server validates permissions before state changes

## Next Steps

- [API Reference](./08-api-reference.md) - Complete API documentation
- [Client Hooks](./09-client-hooks.md) - React hooks documentation
- [State Management](./10-state-management.md) - Zustand store documentation
