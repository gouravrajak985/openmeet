# SheryMeet Documentation

SheryMeet is a secure, high-quality video conferencing platform built on top of LiveKit. This documentation covers the complete infrastructure, explaining how all components work together.

## Documentation Index

### Core Concepts

1. **[What is LiveKit](./01-what-is-livekit.md)** - Introduction to LiveKit and why SheryMeet uses it
2. **[Ingress and Egress](./02-ingress-egress.md)** - Understanding media input/output in LiveKit
3. **[Webhooks](./03-webhooks.md)** - How LiveKit webhooks work and how SheryMeet handles them
4. **[Recording](./04-recording.md)** - How meeting recording works with LiveKit Egress and S3

### SDK Integration

5. **[LiveKit SDKs](./05-livekit-sdks.md)** - Overview of LiveKit client and server SDKs
6. **[SDK Integration](./06-sdk-integration.md)** - How SheryMeet integrates with LiveKit SDKs

### SheryMeet Architecture

7. **[Architecture Overview](./07-architecture.md)** - Complete system architecture
8. **[API Reference](./08-api-reference.md)** - All SheryMeet API endpoints explained
9. **[Client Hooks](./09-client-hooks.md)** - React hooks for media and room management
10. **[State Management](./10-state-management.md)** - Zustand store and meeting state

### Complete Guide

11. **[Complete Guide](./11-complete-guide.md)** - Integration flow, deployment, scaling, and operations

## Quick Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         SheryMeet                                │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────────────┐  │
│  │  Next.js    │    │   LiveKit   │    │      MongoDB        │  │
│  │  Frontend   │◄──►│   Server    │◄──►│    (Mongoose)       │  │
│  │  (React 19) │    │  (WebRTC)   │    │                     │  │
│  └─────────────┘    └─────────────┘    └─────────────────────┘  │
│         │                  │                     │               │
│         │                  │                     │               │
│         ▼                  ▼                     ▼               │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────────────┐  │
│  │  livekit-   │    │   Egress    │    │     Recordings      │  │
│  │   client    │    │  (to S3)    │    │       (S3)          │  │
│  │    SDK      │    │             │    │                     │  │
│  └─────────────┘    └─────────────┘    └─────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

## Tech Stack

| Component         | Technology                           |
| ----------------- | ------------------------------------ |
| Frontend          | Next.js 16, React 19, Tailwind CSS 4 |
| State             | Zustand                              |
| Media Server      | LiveKit Cloud/Self-hosted            |
| Database          | MongoDB (Mongoose)                   |
| Recording Storage | AWS S3                               |
| Real-time         | WebRTC via LiveKit                   |
| Authentication    | HMAC API Keys                        |

## Key Features

- HD Video Conferencing (up to 1080p)
- Screen Sharing with Audio
- Real-time Chat
- Meeting Recording to S3
- Live Transcription
- Multiple Layout Modes
- Participant Moderation
- Role-based Permissions (Host, Co-host, Panelist, Participant)
