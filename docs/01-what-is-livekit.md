# What is LiveKit

## Overview

LiveKit is an open-source, real-time communication platform that provides the infrastructure for building video, audio, and data applications. It handles all the complexity of WebRTC, making it easier to build production-quality video conferencing applications.

## Why SheryMeet Uses LiveKit

### 1. WebRTC Complexity Abstraction

WebRTC is powerful but complex. LiveKit abstracts away:

- ICE candidate negotiation
- STUN/TURN server management
- Codec selection and transcoding
- Bandwidth estimation
- Packet loss recovery

### 2. Scalability

LiveKit uses a Selective Forwarding Unit (SFU) architecture:

- Participants send their streams once to the server
- Server forwards streams selectively to other participants
- Enables large meetings without exponential bandwidth growth

```
Traditional P2P (Mesh):          LiveKit SFU:
    ┌───┐                           ┌───┐
    │ A │◄────────►                 │ A │
    └───┘          \                └───┘
      ▲             \                  │
      │              \                 ▼
      │               \            ┌──────┐
      ▼                ────────────│      │
    ┌───┐                          │ SFU  │◄───────────┐
    │ B │◄─────────────────────────│      │            │
    └───┘                          └──────┘            │
      ▲                               ▲                │
      │                               │                │
      └───────────────────────────────┘           ┌───┐
                                                  │ C │
                                                  └───┘
```

### 3. Key Features Used by SheryMeet

| Feature                  | SheryMeet Usage                                |
| ------------------------ | ---------------------------------------------- |
| **Room Management**      | Create/delete meeting rooms                    |
| **Token Authentication** | JWT-based participant authentication           |
| **Simulcast**            | Multiple quality layers for adaptive streaming |
| **Data Channels**        | Real-time chat and reactions                   |
| **Egress**               | Recording meetings to S3                       |
| **Webhooks**             | Room and egress event notifications            |

## LiveKit Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                      LiveKit Server                           │
├──────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐   │
│  │   Router    │  │    Room     │  │    Participant      │   │
│  │  (WebRTC)   │  │  Management │  │    Management       │   │
│  └─────────────┘  └─────────────┘  └─────────────────────┘   │
│                                                               │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐   │
│  │   Egress    │  │   Ingress   │  │     Webhooks        │   │
│  │  (Record)   │  │  (Stream In)│  │   (Notifications)   │   │
│  └─────────────┘  └─────────────┘  └─────────────────────┘   │
└──────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌──────────────────────────────────────────────────────────────┐
│                    Client Applications                        │
├──────────────────────────────────────────────────────────────┤
│  Web (JS/TS)  │  iOS (Swift)  │  Android (Kotlin)  │  React  │
└──────────────────────────────────────────────────────────────┘
```

## Core Concepts

### Rooms

A Room is a virtual space where participants meet. Each room has:

- A unique name (roomId in SheryMeet)
- Metadata (JSON for custom data)
- Configuration (max participants, empty timeout)

### Participants

Participants are users in a room:

- **Identity**: Unique identifier within the room
- **Name**: Display name
- **Metadata**: Custom JSON data (role, email, etc.)
- **Permissions**: What they can do (publish, subscribe, admin)

### Tracks

Tracks are media streams:

- **Audio Track**: Microphone input
- **Video Track**: Camera input
- **Screen Share Track**: Screen capture
- **Screen Share Audio**: System audio from screen share

### Data Channels

Reliable messaging between participants:

- Used for chat messages
- Reactions
- Hand raises
- Custom signaling

## LiveKit vs Alternatives

| Feature       | LiveKit         | Twilio     | Daily.co   |
| ------------- | --------------- | ---------- | ---------- |
| Open Source   | Yes             | No         | No         |
| Self-hostable | Yes             | No         | No         |
| Pricing       | Usage-based     | Per minute | Per minute |
| WebRTC        | Full            | Full       | Full       |
| Recording     | Built-in Egress | Add-on     | Built-in   |
| React SDK     | Official        | Community  | Official   |

## Configuration in SheryMeet

SheryMeet connects to LiveKit using environment variables:

```env
# LiveKit Server URL (WebSocket)
LIVEKIT_URL=wss://your-livekit-server.com

# API Credentials (for server SDK)
LIVEKIT_API_KEY=your-api-key
LIVEKIT_API_SECRET=your-api-secret

# Token TTL (time-to-live in seconds)
LIVEKIT_TOKEN_TTL=86400

# Room settings
MAX_PARTICIPANTS=100
ROOM_EMPTY_TIMEOUT=300
```

## Next Steps

- [Ingress and Egress](./02-ingress-egress.md) - Learn about media input/output
- [LiveKit SDKs](./05-livekit-sdks.md) - Explore the client and server SDKs
