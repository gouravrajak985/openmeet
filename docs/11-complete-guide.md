# SheryMeet Complete Guide

This document covers everything about SheryMeet: integration flow, architecture, deployment, scaling, and operational knowledge.

---

## Table of Contents

1. [Quick Start Integration](#1-quick-start-integration)
2. [Full Integration Flow](#2-full-integration-flow)
3. [Internal Architecture & Flow](#3-internal-architecture--flow)
4. [Current Deployment](#4-current-deployment)
5. [Deployment Guides](#5-deployment-guides)
   - [5.1 EC2 Single Server (Normal)](#51-ec2-single-server-deployment-normal)
   - [5.2 EKS Kubernetes (Production)](#52-eks-kubernetes-deployment-production)
   - [5.3 GitHub Actions CI/CD](#53-github-actions-cicd-pipeline)
6. [Server Management Scripts](#6-server-management-scripts)
7. [Scaling Guide](#7-scaling-guide)
8. [Environment Configuration](#8-environment-configuration)
9. [Operational Knowledge](#9-operational-knowledge)

---

## 1. Quick Start Integration

### Step 1: Get API Credentials

```bash
# On SheryMeet server
pnpm create-client
```

This outputs:

```
SHERYMEET_API_KEY=sm_live_xxxxx
SHERYMEET_CLIENT_SECRET=sm_sec_xxxxx
```

**Store these securely - they cannot be retrieved again.**

### Step 2: Create a Meeting (Backend)

```javascript
const crypto = require("crypto");

const apiKey = process.env.SHERYMEET_API_KEY;
const secret = process.env.SHERYMEET_CLIENT_SECRET;
const baseUrl = "https://meet.yourdomain.com";

// Generate signature
function signRequest(method, path, body) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = crypto.randomBytes(16).toString("hex");

  const sortKeys = (obj) => {
    if (typeof obj !== "object" || obj === null) return obj;
    if (Array.isArray(obj)) return obj.map(sortKeys);
    return Object.keys(obj)
      .sort()
      .reduce((acc, key) => {
        acc[key] = sortKeys(obj[key]);
        return acc;
      }, {});
  };

  const bodyHash = body
    ? crypto
        .createHash("sha256")
        .update(JSON.stringify(sortKeys(body)))
        .digest("hex")
    : crypto.createHash("sha256").update("").digest("hex");

  const payload = [method, new URL(baseUrl).host, path, "", timestamp, nonce, bodyHash, ""].join(
    "\n",
  );
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("hex");

  return {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "x-timestamp": timestamp,
    "x-nonce": nonce,
    "x-signature-version": "v1",
    "x-signature": signature,
  };
}

// Create meeting
async function createMeeting() {
  const body = { passcode: "123456", isRecording: true };
  const headers = signRequest("POST", "/api/v1/webinars/create", body);

  const res = await fetch(`${baseUrl}/api/v1/webinars/create`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  return res.json();
  // Returns: { webinarId, startUrl, registrationUrl }
}
```

### Step 3: Register Participants (Backend)

```javascript
async function registerParticipant(webinarId, name, email) {
  const body = { firstName: name.split(" ")[0], lastName: name.split(" ")[1] || "", email };
  const path = `/api/v1/webinars/${webinarId}/registrants`;
  const headers = signRequest("POST", path, body);

  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const { data } = await res.json();
  // Build join URL with token in hash fragment (not query string!)
  return `${baseUrl}/meet/${webinarId}#token=${data.token}`;
}
```

### Step 4: Join Meeting (Frontend)

**Option A: Direct Link**

```html
<a href="https://meet.yourdomain.com/meet/01HXYZ#token=eyJ...">Join Meeting</a>
```

**Option B: Embed SDK**

```html
<div id="meeting" style="width: 100%; height: 600px;"></div>
<script src="https://unpkg.com/sherymeet-sdk/dist/index.global.js"></script>
<script>
  const meet = new SheryMeet({
    container: "#meeting",
    baseUrl: "https://meet.yourdomain.com",
  });

  meet.join("room-id", {
    token: "eyJ...", // From your backend
    username: "John Doe",
  });

  meet.on("joined", () => console.log("Connected!"));
  meet.on("meeting-ended", () => meet.destroy());
</script>
```

---

## 2. Full Integration Flow

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          COMPLETE INTEGRATION FLOW                           │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────┐                                        ┌─────────────────────┐
│   Your      │                                        │     SheryMeet       │
│   Backend   │                                        │       Server        │
└──────┬──────┘                                        └──────────┬──────────┘
       │                                                          │
       │  1. POST /api/v1/webinars/create                        │
       │     { passcode, isRecording }                           │
       │     + HMAC signature headers                            │
       │─────────────────────────────────────────────────────────►│
       │                                                          │
       │                                    2. Create room in DB  │
       │                                       Generate host token│
       │◄─────────────────────────────────────────────────────────│
       │  { webinarId, startUrl }                                │
       │                                                          │
       │  3. Store webinarId, send startUrl to host              │
       │                                                          │
┌──────┴──────┐                                                   │
│    Host     │                                                   │
│   Browser   │                                                   │
└──────┬──────┘                                                   │
       │                                                          │
       │  4. Open startUrl (contains token in hash)              │
       │─────────────────────────────────────────────────────────►│
       │                                                          │
       │                                    5. Load meeting page  │
       │◄─────────────────────────────────────────────────────────│
       │                                                          │
       │  6. Click "Start Meeting"                               │
       │     POST /api/server/{id}/start                         │
       │─────────────────────────────────────────────────────────►│
       │                                                          │
       │                                    7. Create room on     │
       │                                       LiveKit server     │
       │                                       Start recording    │
       │                                       (if enabled)       │
       │                                                          │
       │  8. Connect to LiveKit via WebRTC                       │
       │◄─────────────────────────────────────────────────────────│
       │                                                          │
       │                                                          │
┌──────┴──────┐                                                   │
│   Your      │  9. Register participant                         │
│   Backend   │     POST /api/v1/webinars/{id}/registrants       │
└──────┬──────┘─────────────────────────────────────────────────►│
       │                                                          │
       │                                   10. Create member,     │
       │◄─────────────────────────────────────── generate token   │
       │  { token }                                              │
       │                                                          │
       │  11. Send join URL to participant                       │
       │                                                          │
┌──────┴──────┐                                                   │
│ Participant │                                                   │
│   Browser   │                                                   │
└──────┬──────┘                                                   │
       │  12. Open join URL                                      │
       │─────────────────────────────────────────────────────────►│
       │                                                          │
       │  13. Connect to LiveKit                                 │
       │◄─────────────────────────────────────────────────────────│
       │                                                          │
       │                  ═══════════════════                     │
       │                     MEETING ACTIVE                       │
       │                  ═══════════════════                     │
       │                                                          │
       │  14. Host ends meeting                                  │
       │      POST /api/server/{id}/end                          │
       │─────────────────────────────────────────────────────────►│
       │                                                          │
       │                                   15. Stop recording     │
       │                                       Delete LiveKit room│
       │                                       Update DB status   │
       │                                                          │
       │  16. Webhook: egress_ended                              │
       │◄─────────────────────────────────────────────────────────│
       │                                   (Recording saved to S3)│
       │                                                          │
```

---

## 3. Internal Architecture & Flow

### System Components

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            SHERYMEET ARCHITECTURE                            │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │                         FRONTEND (Next.js 16)                        │    │
│  ├─────────────────────────────────────────────────────────────────────┤    │
│  │                                                                      │    │
│  │  PreJoinScreen ────► ConferenceRoom ────► LayoutManager             │    │
│  │       │                    │                    │                    │    │
│  │       │                    │                    ├── ParticipantTile  │    │
│  │       │                    │                    └── ScreenShareTile  │    │
│  │       │                    │                                         │    │
│  │       │                    ├── ChatPanel                            │    │
│  │       │                    ├── ParticipantsPanel                    │    │
│  │       │                    └── SettingsPanel                        │    │
│  │       │                                                              │    │
│  │       └──────────────────────────────────────────────────────────┐  │    │
│  │                                                                   │  │    │
│  │  ┌────────────────────── REACT HOOKS ──────────────────────────┐ │  │    │
│  │  │                                                              │ │  │    │
│  │  │  useRoomConnection  ◄── Manages LiveKit Room connection     │ │  │    │
│  │  │  useLocalMedia      ◄── Camera/Mic preview (pre-join)       │ │  │    │
│  │  │  useChat            ◄── Data channels for messaging         │ │  │    │
│  │  │  useScreenShare     ◄── Screen sharing with audio           │ │  │    │
│  │  │  useParticipants    ◄── Track all participants              │ │  │    │
│  │  │                                                              │ │  │    │
│  │  └──────────────────────────────────────────────────────────────┘ │  │    │
│  │                               │                                    │  │    │
│  │                               ▼                                    │  │    │
│  │  ┌─────────────────── ZUSTAND STORE ───────────────────────────┐  │  │    │
│  │  │  useMeetingStore                                             │  │  │    │
│  │  │  - User preferences (audio/video, devices)                   │  │  │    │
│  │  │  - Connection state (roomId, token, status)                  │  │  │    │
│  │  │  - UI state (sidebar, layout, pins)                          │  │  │    │
│  │  │  - Synced state (chat, raised hands, transcriptions)         │  │  │    │
│  │  └──────────────────────────────────────────────────────────────┘  │  │    │
│  │                                                                      │    │
│  └──────────────────────────────────────────────────────────────────────┘    │
│                                      │                                       │
│                                      │ WebSocket + WebRTC                    │
│                                      ▼                                       │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                         LIVEKIT SERVER                                │   │
│  ├──────────────────────────────────────────────────────────────────────┤   │
│  │  - SFU (Selective Forwarding Unit) for media routing                 │   │
│  │  - WebRTC signaling                                                   │   │
│  │  - TURN/STUN for NAT traversal                                       │   │
│  │  - Simulcast for adaptive streaming                                   │   │
│  │  - Egress for recording to S3                                        │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
│                                      │                                       │
│                                      │ Webhooks                              │
│                                      ▼                                       │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                        BACKEND (Next.js API Routes)                   │   │
│  ├──────────────────────────────────────────────────────────────────────┤   │
│  │                                                                       │   │
│  │  /api/v1/webinars/*           ◄── Public API (HMAC auth)             │   │
│  │    ├── create                     Create meetings                     │   │
│  │    ├── [id]                       Get meeting details                 │   │
│  │    ├── [id]/registrants           Register participants               │   │
│  │    └── end                        End meeting                         │   │
│  │                                                                       │   │
│  │  /api/server/[sessionId]/*    ◄── Room Operations (JWT auth)         │   │
│  │    ├── start                      Start meeting                       │   │
│  │    ├── end                        End meeting                         │   │
│  │    ├── details                    Get room info                       │   │
│  │    ├── recording                  Start/stop recording                │   │
│  │    ├── chat-lock                  Enable/disable chat                 │   │
│  │    ├── chat-slow-mode             Set slow mode                       │   │
│  │    └── participants/*             Moderation controls                 │   │
│  │                                                                       │   │
│  │  /api/webhooks/livekit        ◄── LiveKit event receiver             │   │
│  │                                                                       │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
│                                      │                                       │
│              ┌───────────────────────┼───────────────────────┐              │
│              │                       │                       │              │
│              ▼                       ▼                       ▼              │
│  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐    │
│  │      MongoDB       │  │       Redis        │  │      AWS S3        │    │
│  ├────────────────────┤  ├────────────────────┤  ├────────────────────┤    │
│  │ - ConferenceRoom   │  │ - Rate limiting    │  │ - Recordings       │    │
│  │ - Recording        │  │ - Nonce storage    │  │ - MP4 files        │    │
│  │ - RoomMember       │  │ - Session cache    │  │                    │    │
│  │ - ApiClient        │  │                    │  │                    │    │
│  │ - Audit logs       │  │                    │  │                    │    │
│  └────────────────────┘  └────────────────────┘  └────────────────────┘    │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Data Flow for Key Operations

#### Token Generation Flow

```
API Request → verifyHMAC → generateToken() → AccessToken.addGrant() → JWT
                                │
                                ├── Look up RoomMember by email
                                ├── Create if not exists (with role)
                                ├── Set permissions based on role:
                                │   - HOST: roomAdmin=true, canPublish=true
                                │   - CO_HOST: roomAdmin=true, canPublish=true
                                │   - PANELIST: canPublish=true (mic+cam only)
                                │   - PARTICIPANT: subscribe only (webinar)
                                └── Return signed JWT
```

#### Recording Flow

```
Host clicks Record → POST /api/server/{id}/recording
                            │
                            ├── Verify token (must be roomAdmin)
                            ├── Atomic: set isRecording=true in DB
                            ├── Start LiveKit Egress:
                            │   - RoomCompositeEgress
                            │   - 1080p @ 30fps
                            │   - Speaker layout
                            │   - Output to S3
                            ├── Create Recording document in MongoDB
                            └── Return egressId

LiveKit Egress running...
        │
        └── Uploads directly to S3
        └── Sends webhooks: egress_started, egress_updated, egress_ended

Webhook: egress_ended → /api/webhooks/livekit
                            │
                            ├── Verify webhook signature
                            ├── Extract file results (S3 location, duration)
                            └── Update Recording document with:
                                - recordingUrl
                                - duration
                                - status: completed
```

---

## 4. Current Deployment

### Deployment Targets

| Environment     | Type  | Location       | Purpose              |
| --------------- | ----- | -------------- | -------------------- |
| **Development** | Local | localhost:3000 | Local development    |
| **Testing**     | EC2   | AWS ap-south-1 | CI/CD testing        |
| **Production**  | EKS   | AWS ap-south-2 | Production workloads |

### Production Infrastructure

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         AWS PRODUCTION INFRASTRUCTURE                        │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │                           Route 53 / DNS                              │  │
│  │                                                                       │  │
│  │  meet.yourdomain.com ─────────────────────► ALB (HTTP/WS)            │  │
│  │  turn.yourdomain.com ─────────────────────► NLB (UDP/TCP)            │  │
│  │  whip.yourdomain.com ─────────────────────► ALB                      │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                      │                                       │
│                                      ▼                                       │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │                            EKS CLUSTER                                │  │
│  ├───────────────────────────────────────────────────────────────────────┤  │
│  │                                                                       │  │
│  │  ┌─────────────────── NAMESPACE: default ──────────────────────────┐ │  │
│  │  │                                                                  │ │  │
│  │  │  ┌──────────────┐                                               │ │  │
│  │  │  │  SheryMeet   │ ◄── Next.js App (Deployment)                  │ │  │
│  │  │  │  App Pods    │     Replicas: 2-10 (HPA)                      │ │  │
│  │  │  └──────────────┘                                               │ │  │
│  │  │                                                                  │ │  │
│  │  └──────────────────────────────────────────────────────────────────┘ │  │
│  │                                                                       │  │
│  │  ┌─────────────────── NAMESPACE: livekit ──────────────────────────┐ │  │
│  │  │                                                                  │ │  │
│  │  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐  │ │  │
│  │  │  │   LiveKit    │  │    Egress    │  │       Redis          │  │ │  │
│  │  │  │   Server     │  │   Service    │  │    (Persistence)     │  │ │  │
│  │  │  │  (DaemonSet) │  │ (Deployment) │  │    (Deployment)      │  │ │  │
│  │  │  └──────────────┘  └──────────────┘  └──────────────────────┘  │ │  │
│  │  │                                                                  │ │  │
│  │  └──────────────────────────────────────────────────────────────────┘ │  │
│  │                                                                       │  │
│  │  ┌─────────────────── NODE GROUPS ─────────────────────────────────┐ │  │
│  │  │                                                                  │ │  │
│  │  │  system-nodes:  t3.medium × 2    (cluster add-ons)              │ │  │
│  │  │  livekit-nodes: c5.xlarge × 2-10 (media processing)             │ │  │
│  │  │                                                                  │ │  │
│  │  └──────────────────────────────────────────────────────────────────┘ │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                              │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │                         EXTERNAL SERVICES                             │  │
│  ├───────────────────────────────────────────────────────────────────────┤  │
│  │                                                                       │  │
│  │  MongoDB Atlas ◄── Database (managed)                                │  │
│  │  ElastiCache   ◄── Redis (managed, optional)                         │  │
│  │  S3 Bucket     ◄── Recording storage                                 │  │
│  │  ACM           ◄── TLS certificates                                  │  │
│  │  ECR           ◄── Docker image registry                             │  │
│  │                                                                       │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

### CI/CD Pipeline

```
GitHub Push (testing branch)
        │
        ▼
┌─────────────────────────────────────────┐
│           GitHub Actions                 │
├─────────────────────────────────────────┤
│                                          │
│  1. Build Docker image                  │
│  2. Push to ECR (latest + SHA tag)      │
│  3. SSM command to EC2:                 │
│     - docker pull                       │
│     - docker rm -f (old container)      │
│     - docker run (new container)        │
│                                          │
└─────────────────────────────────────────┘
```

---

## 5. Deployment Guides

### 5.1 EC2 Single Server Deployment (Normal)

This is the simpler deployment option - runs SheryMeet and LiveKit on separate EC2 instances.

#### Prerequisites

```bash
# Install AWS CLI
curl "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o "awscliv2.zip"
unzip awscliv2.zip && sudo ./aws/install

# Configure AWS credentials
aws configure
# Enter: Access Key ID, Secret Key, Region (ap-south-1)
```

#### Step 1: Configure `.env.deploy`

```bash
# Create .env.deploy in project root
cat > .env.deploy << 'EOF'
# ═══════════════════════════════════════════════════════════════════
# AWS DEPLOYMENT CONFIGURATION
# ═══════════════════════════════════════════════════════════════════

# ── AWS Region & VPC ─────────────────────────────────────────────────
AWS_REGION=ap-south-1
AWS_VPC_NAME=sherymeet-vpc

# ── ECR (Container Registry) ─────────────────────────────────────────
AWS_ECR_IMAGE=123456789.dkr.ecr.ap-south-1.amazonaws.com/sherymeet-app:latest

# ── IAM ──────────────────────────────────────────────────────────────
IAM_ROLE_NAME=sherymeet-ec2-role
IAM_PROFILE_NAME=sherymeet-ec2-profile

# ── Security Groups ──────────────────────────────────────────────────
SHERYMEET_SECURITY_GROUP_NAME=sherymeet-sg
LIVEKIT_SECURITY_GROUP_NAME=livekit-sg

# ── SheryMeet EC2 Instance ───────────────────────────────────────────
SHERYMEET_INSTANCE_TYPE=t3.medium
SHERYMEET_INSTANCE_NAME=sherymeet-app
SHERYMEET_DOMAIN=meet.yourdomain.com
SHERYMEET_SECRET_MANAGER_NAME=sherymeet-env

# ── LiveKit EC2 Instance ─────────────────────────────────────────────
LIVEKIT_INSTANCE_TYPE=c5.xlarge
LIVEKIT_INSTANCE_NAME=livekit-server
LIVEKIT_DOMAIN=livekit.yourdomain.com
LIVEKIT_TURN_DOMAIN=turn.yourdomain.com
LIVEKIT_WHIP_DOMAIN=whip.yourdomain.com
LIVEKIT_WEBHOOK_DOMAIN=meet.yourdomain.com

# ── Redis ────────────────────────────────────────────────────────────
REDIS_INSTANCE_NAME=sherymeet-redis
REDIS_PASSWORD=your-secure-redis-password
EOF
```

#### Step 2: Create Security Groups

```bash
cd .deployinfra/aws
bash csg.sh
```

This creates:

- `sherymeet-sg`: Ports 80, 443, 3000
- `livekit-sg`: Ports 443, 7880, 7881, 3478, 5349, 50000-60000

#### Step 3: Deploy Redis

```bash
bash rd.sh
```

#### Step 4: Push Secrets to AWS Secrets Manager

```bash
bash secrets.sh
```

This uploads your `.env` to AWS Secrets Manager for secure retrieval at boot.

#### Step 5: Build and Push Docker Image

```bash
bash aws.ecr.sh
```

This:

1. Creates ECR repository (if needed)
2. Builds Docker image with `NEXT_PUBLIC_*` vars
3. Pushes to ECR with `latest` and git hash tags

#### Step 6: Deploy LiveKit Server

```bash
bash lk.sh
```

Output includes:

```
LIVEKIT_URL=wss://livekit.yourdomain.com
LIVEKIT_API_KEY=abc123...
LIVEKIT_API_SECRET=xyz789...
```

**Important:** Point DNS records to the LiveKit public IP:

- `livekit.yourdomain.com` → LiveKit IP
- `turn.yourdomain.com` → LiveKit IP
- `whip.yourdomain.com` → LiveKit IP

#### Step 7: Deploy SheryMeet App

```bash
bash sm.sh
```

This:

1. Launches Ubuntu 24.04 EC2 instance
2. Installs Docker via cloud-init
3. Pulls secrets from Secrets Manager
4. Runs SheryMeet container
5. Sets up Caddy for TLS termination

**Point DNS:** `meet.yourdomain.com` → SheryMeet public IP

#### Redeployment Commands

```bash
# Redeploy with latest image (no downtime, keeps IP)
bash sm.sh --redeploy

# Full redeploy (new instance, new IP)
bash sm.sh --update

# Destroy instances
bash sm.sh --delete
```

---

### 5.2 EKS Kubernetes Deployment (Production)

For production workloads with auto-scaling.

#### Prerequisites

```bash
# Install tools
brew install awscli eksctl kubectl helm

# Configure AWS
aws configure
```

#### Step 1: Configure `.env.deploy` for EKS

```bash
cat >> .env.deploy << 'EOF'

# ═══════════════════════════════════════════════════════════════════
# EKS KUBERNETES CONFIGURATION
# ═══════════════════════════════════════════════════════════════════

# ── Cluster ──────────────────────────────────────────────────────────
CLUSTER_NAME=sherymeet-cluster
K8S_VERSION=1.31

# ── Node Sizing ──────────────────────────────────────────────────────
NODE_INSTANCE_TYPE=c5.xlarge
NODE_COUNT=2
NODE_MIN=1
NODE_MAX=10

# ── ACM Certificate (for ALB TLS) ────────────────────────────────────
# Get from AWS Console → Certificate Manager
ACM_CERTIFICATE_ARN=arn:aws:acm:ap-south-2:123456789:certificate/xxx
EOF
```

#### Step 2: Create EKS Cluster

```bash
cd .deployinfra/aws/kubernetes

# Preview what will be created
./eks-setup.sh --dry-run

# Create cluster (~20 minutes)
./eks-setup.sh
```

This creates:

- EKS cluster with OIDC provider
- System node group (t3.medium × 2)
- LiveKit node group (c5.xlarge × 2-10)
- AWS Load Balancer Controller
- Metrics Server for HPA
- Security group rules for LiveKit ports

#### Step 3: Deploy LiveKit to Kubernetes

```bash
# Preview manifests
./deploy.sh --dry-run

# Deploy
./deploy.sh
```

This deploys:

- Namespace: `livekit`
- Redis (Deployment + Service)
- LiveKit Server (DaemonSet - one per node)
- Egress Service (Deployment)
- Ingress Controller for WHIP/RTMP
- ALB Ingress for HTTP/WebSocket
- NLB for TURN/UDP traffic

#### Step 4: Configure DNS

After deployment, get load balancer addresses:

```bash
kubectl get ingress livekit-alb -n livekit
kubectl get service livekit-nlb -n livekit
```

Point DNS:

- `livekit.yourdomain.com` → ALB hostname
- `whip.yourdomain.com` → ALB hostname
- `turn.yourdomain.com` → NLB hostname

#### Step 5: Deploy SheryMeet to EKS

Create deployment manifest:

```yaml
# sherymeet-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: sherymeet
spec:
  replicas: 2
  selector:
    matchLabels:
      app: sherymeet
  template:
    metadata:
      labels:
        app: sherymeet
    spec:
      containers:
        - name: sherymeet
          image: 123456789.dkr.ecr.ap-south-2.amazonaws.com/sherymeet-app:latest
          ports:
            - containerPort: 3000
          envFrom:
            - secretRef:
                name: sherymeet-env
          resources:
            requests:
              memory: "512Mi"
              cpu: "250m"
            limits:
              memory: "1Gi"
              cpu: "1000m"
---
apiVersion: v1
kind: Service
metadata:
  name: sherymeet
spec:
  selector:
    app: sherymeet
  ports:
    - port: 80
      targetPort: 3000
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: sherymeet-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: sherymeet
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

Deploy:

```bash
kubectl apply -f sherymeet-deployment.yaml
```

#### EKS Management Commands

```bash
# View pods
kubectl get pods -n livekit
kubectl get pods -l app=sherymeet

# View logs
kubectl logs -n livekit -l app.kubernetes.io/name=livekit -f
kubectl logs -l app=sherymeet -f

# Scale nodes manually
eksctl scale nodegroup \
  --cluster sherymeet-cluster \
  --name livekit-nodes \
  --nodes 5

# Delete LiveKit resources (keeps cluster)
./deploy.sh --delete

# Delete entire cluster
./eks-setup.sh --delete
```

---

### 5.3 GitHub Actions CI/CD Pipeline

The project includes automated CI/CD via GitHub Actions.

#### Workflow File: `.github/workflows/deploy.yml`

```yaml
name: Build, Push and Deploy

on:
  push:
    branches:
      - testing # Triggers on push to testing branch

jobs:
  build-and-push:
    name: Build & Push
    runs-on: ubuntu-latest
    steps:
      - name: Checkout Code
        uses: actions/checkout@v4

      - name: Configure AWS Credentials
        uses: aws-actions/configure-aws-credentials@v4
        with:
          aws-access-key-id: ${{ secrets.AWS_ACCESS_KEY_ID }}
          aws-secret-access-key: ${{ secrets.AWS_SECRET_ACCESS_KEY }}
          aws-region: ${{ secrets.AWS_REGION }}

      - name: Log in to Amazon ECR
        id: login-ecr
        uses: aws-actions/amazon-ecr-login@v2

      - name: Build and Push Image
        env:
          ECR_REGISTRY: ${{ steps.login-ecr.outputs.registry }}
          ECR_REPOSITORY: ${{ secrets.ECR_REPOSITORY }}
          IMAGE_TAG: ${{ github.sha }}
        run: |
          docker build \
            --build-arg NEXT_PUBLIC_LIVEKIT_URL=${{ secrets.NEXT_PUBLIC_LIVEKIT_URL }} \
            --build-arg NEXT_PUBLIC_API_URL=${{ secrets.NEXT_PUBLIC_API_URL }} \
            -t $ECR_REGISTRY/$ECR_REPOSITORY:$IMAGE_TAG \
            -t $ECR_REGISTRY/$ECR_REPOSITORY:latest .
          docker push $ECR_REGISTRY/$ECR_REPOSITORY:$IMAGE_TAG
          docker push $ECR_REGISTRY/$ECR_REPOSITORY:latest

  deploy:
    needs: build-and-push
    runs-on: ubuntu-latest
    steps:
      - name: Deploy via SSM
        run: |
          # Find EC2 instance by tag
          INSTANCE_ID=$(aws ec2 describe-instances \
            --filters "Name=tag:Name,Values=$INSTANCE_TAG_NAME" \
            --query "Reservations[0].Instances[0].InstanceId" \
            --output text)

          # Send deployment command via SSM
          aws ssm send-command \
            --instance-ids "$INSTANCE_ID" \
            --document-name "AWS-RunShellScript" \
            --parameters 'commands=[
              "aws ecr get-login-password | docker login --username AWS --password-stdin $ECR_REGISTRY",
              "docker pull $IMAGE",
              "docker rm -f sherymeet || true",
              "docker run -d --name sherymeet -p 3000:3000 --env-file /home/ubuntu/sherymeet.env $IMAGE"
            ]'
```

#### Required GitHub Secrets

Configure these in GitHub → Settings → Secrets:

| Secret                    | Description                     |
| ------------------------- | ------------------------------- |
| `AWS_ACCESS_KEY_ID`       | AWS access key                  |
| `AWS_SECRET_ACCESS_KEY`   | AWS secret key                  |
| `AWS_REGION`              | AWS region (e.g., `ap-south-1`) |
| `ECR_REPOSITORY`          | ECR repo name (`sherymeet-app`) |
| `NEXT_PUBLIC_LIVEKIT_URL` | `wss://livekit.yourdomain.com`  |
| `NEXT_PUBLIC_API_URL`     | `https://meet.yourdomain.com`   |

#### How It Works

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          CI/CD PIPELINE FLOW                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  Developer pushes to 'testing' branch                                       │
│         │                                                                    │
│         ▼                                                                    │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │                    GitHub Actions Runner                             │    │
│  ├─────────────────────────────────────────────────────────────────────┤    │
│  │                                                                      │    │
│  │  1. Checkout code                                                   │    │
│  │  2. Configure AWS credentials                                       │    │
│  │  3. Login to ECR                                                    │    │
│  │  4. Build Docker image with NEXT_PUBLIC_* args                      │    │
│  │  5. Tag with :latest and :$COMMIT_SHA                              │    │
│  │  6. Push to ECR                                                     │    │
│  │                                                                      │    │
│  └──────────────────────────────────┬──────────────────────────────────┘    │
│                                      │                                       │
│                                      ▼                                       │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │                         Deploy Job                                   │    │
│  ├─────────────────────────────────────────────────────────────────────┤    │
│  │                                                                      │    │
│  │  1. Find EC2 instance by Name tag                                   │    │
│  │  2. Send SSM command to instance:                                   │    │
│  │     - Login to ECR                                                  │    │
│  │     - Pull latest image                                             │    │
│  │     - Stop old container                                            │    │
│  │     - Start new container with env file                             │    │
│  │                                                                      │    │
│  └──────────────────────────────────┬──────────────────────────────────┘    │
│                                      │                                       │
│                                      ▼                                       │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │                      EC2 Instance                                    │    │
│  ├─────────────────────────────────────────────────────────────────────┤    │
│  │                                                                      │    │
│  │  New container running with:                                        │    │
│  │  - Latest code from testing branch                                  │    │
│  │  - Environment from /home/ubuntu/sherymeet.env                      │    │
│  │  - Zero downtime (old container removed after new starts)           │    │
│  │                                                                      │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

#### Manual Trigger

To manually trigger deployment without pushing:

```bash
# From local machine with AWS CLI configured
cd .deployinfra/aws
bash sm.sh --redeploy
```

---

## 6. Server Management Scripts

### Directory Structure

```
.deployinfra/aws/
├── kubernetes/
│   ├── eks-setup.sh          # Create/delete EKS cluster
│   ├── deploy.sh             # Deploy/delete LiveKit to K8s
│   ├── 00-namespace.yaml     # Kubernetes namespace
│   ├── 01-secrets.yaml       # Secrets (templated)
│   ├── 02-configmap.yaml     # ConfigMap
│   ├── 03-redis.yaml         # Redis deployment
│   ├── 04-livekit-server.yaml# LiveKit DaemonSet
│   ├── 05-egress.yaml        # Egress service
│   ├── 06-ingress.yaml       # Internal ingress
│   ├── 07-alb-ingress.yaml   # AWS ALB ingress
│   ├── 08-node-autoscaling.yaml # HPA config
│   ├── 09-monitoring.yaml    # Prometheus/Grafana
│   ├── 10-vertical-scaling.yaml # VPA config
│   └── rendered/             # Generated manifests
├── csg.sh                    # Create security groups
├── rd.sh                     # Deploy Redis instance
├── lk.sh                     # Deploy LiveKit EC2
├── sm.sh                     # Deploy SheryMeet EC2
├── secrets.sh                # Push secrets to AWS Secrets Manager
├── aws.ecr.sh                # Build & push to ECR
└── destroy.sh                # Cleanup ALL resources
```

### Script Reference

| Script         | Purpose                      | Commands                                           |
| -------------- | ---------------------------- | -------------------------------------------------- |
| `csg.sh`       | Create security groups       | `bash csg.sh`                                      |
| `rd.sh`        | Deploy Redis EC2             | `bash rd.sh`                                       |
| `lk.sh`        | Deploy LiveKit EC2           | `bash lk.sh`                                       |
| `sm.sh`        | Deploy SheryMeet EC2         | `bash sm.sh`, `--redeploy`, `--update`, `--delete` |
| `secrets.sh`   | Push .env to Secrets Manager | `bash secrets.sh`                                  |
| `aws.ecr.sh`   | Build & push Docker image    | `bash aws.ecr.sh`                                  |
| `destroy.sh`   | Delete ALL AWS resources     | `bash destroy.sh`                                  |
| `eks-setup.sh` | Create/delete EKS cluster    | `--dry-run`, `--delete`                            |
| `deploy.sh`    | Deploy/delete LiveKit to K8s | `--dry-run`, `--delete`                            |

### Common Operations

```bash
# ═══════════════════════════════════════════════════════════════════
# EC2 DEPLOYMENT COMMANDS
# ═══════════════════════════════════════════════════════════════════

# Initial full deployment (run in order)
cd .deployinfra/aws
bash csg.sh              # 1. Create security groups
bash secrets.sh          # 2. Push secrets to Secrets Manager
bash aws.ecr.sh          # 3. Build & push Docker image
bash rd.sh               # 4. Deploy Redis
bash lk.sh               # 5. Deploy LiveKit
bash sm.sh               # 6. Deploy SheryMeet

# Redeploy SheryMeet (pull latest image, no downtime)
bash sm.sh --redeploy

# Full SheryMeet update (new instance, new IP)
bash sm.sh --update

# Delete SheryMeet instances only
bash sm.sh --delete

# Delete EVERYTHING (careful!)
bash destroy.sh

# ═══════════════════════════════════════════════════════════════════
# EKS KUBERNETES COMMANDS
# ═══════════════════════════════════════════════════════════════════

cd .deployinfra/aws/kubernetes

# Create EKS cluster (~20 min)
./eks-setup.sh

# Preview cluster creation
./eks-setup.sh --dry-run

# Deploy LiveKit to K8s
./deploy.sh

# Preview deployment
./deploy.sh --dry-run

# Delete LiveKit from K8s (keeps cluster)
./deploy.sh --delete

# Delete entire EKS cluster
./eks-setup.sh --delete

# ═══════════════════════════════════════════════════════════════════
# KUBECTL COMMANDS
# ═══════════════════════════════════════════════════════════════════

# View all pods
kubectl get pods -A

# View LiveKit pods
kubectl get pods -n livekit

# View logs
kubectl logs -n livekit -l app.kubernetes.io/name=livekit -f

# Scale nodes
eksctl scale nodegroup --cluster sherymeet-cluster --name livekit-nodes --nodes 5

# ═══════════════════════════════════════════════════════════════════
# DOCKER COMMANDS (LOCAL/MANUAL)
# ═══════════════════════════════════════════════════════════════════

# Start with docker-compose
docker-compose up -d

# View logs
docker-compose logs -f app

# Stop
docker-compose down

# Rebuild and restart
docker-compose up -d --build

# Manual container management
docker stop sherymeet
docker rm sherymeet
docker run -d --name sherymeet -p 3000:3000 --env-file .env sherymeet:latest
```

### EKS Cluster Setup

```bash
# Create a new EKS cluster with all prerequisites
cd .deployinfra/aws/kubernetes
./eks-setup.sh

# Preview without changes
./eks-setup.sh --dry-run

# Delete cluster and all resources
./eks-setup.sh --delete
```

### Deploy LiveKit to Kubernetes

```bash
# Full deployment
cd .deployinfra/aws/kubernetes
./deploy.sh

# Preview changes only
./deploy.sh --dry-run

# Delete LiveKit resources (keeps cluster)
./deploy.sh --delete
```

### Docker Compose (Local/Single Server)

```bash
# Start all services
docker-compose up -d

# View logs
docker-compose logs -f app

# Stop all services
docker-compose down

# Stop and remove volumes (WARNING: deletes data)
docker-compose down -v

# Rebuild and restart
docker-compose up -d --build
```

### Manual Docker Commands

```bash
# Build image
docker build \
  --build-arg NEXT_PUBLIC_LIVEKIT_URL=wss://livekit.yourdomain.com \
  --build-arg NEXT_PUBLIC_API_URL=https://meet.yourdomain.com \
  -t sherymeet:latest .

# Run container
docker run -d \
  --name sherymeet \
  --restart unless-stopped \
  -p 3000:3000 \
  --env-file .env \
  sherymeet:latest

# View logs
docker logs -f sherymeet

# Stop container
docker stop sherymeet

# Remove container
docker rm sherymeet
```

---

## 7. Scaling Guide

### Horizontal Pod Autoscaling (HPA)

```yaml
# .deployinfra/aws/kubernetes/08-node-autoscaling.yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: sherymeet-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: sherymeet
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
    - type: Resource
      resource:
        name: memory
        target:
          type: Utilization
          averageUtilization: 80
```

### Node Autoscaling (Cluster Autoscaler / Karpenter)

```bash
# Scale LiveKit node group manually
eksctl scale nodegroup \
  --cluster sherymeet-cluster \
  --name livekit-nodes \
  --nodes 5 \
  --nodes-min 2 \
  --nodes-max 20

# View current nodes
kubectl get nodes -l livekit.io/node-pool=livekit
```

### Scaling Recommendations

| Concurrent Users | SheryMeet Pods | LiveKit Nodes | Instance Type |
| ---------------- | -------------- | ------------- | ------------- |
| 1-50             | 2              | 1             | c5.xlarge     |
| 50-200           | 3-4            | 2             | c5.xlarge     |
| 200-500          | 5-6            | 3-4           | c5.xlarge     |
| 500-1000         | 8-10           | 5-6           | c5.2xlarge    |
| 1000+            | 15+            | 10+           | c5.4xlarge    |

### LiveKit-Specific Scaling

LiveKit uses a DaemonSet (one pod per node), so scaling means:

```bash
# Add more LiveKit nodes
eksctl scale nodegroup \
  --cluster sherymeet-cluster \
  --name livekit-nodes \
  --nodes 5

# LiveKit automatically uses all available nodes
# Each node handles ~100-200 participants depending on video quality
```

---

## 8. Environment Configuration

### Required Variables

```env
# ═══════════════════════════════════════════════════════════════════
# SHERYMEET ENVIRONMENT CONFIGURATION
# ═══════════════════════════════════════════════════════════════════

# ── Application ──────────────────────────────────────────────────────
NODE_ENV=production
NEXT_PUBLIC_API_URL=https://meet.yourdomain.com
WEBSITE_URL=https://yourdomain.com

# ── Database ─────────────────────────────────────────────────────────
MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/sherymeet

# ── Redis (Rate Limiting, Session Cache) ─────────────────────────────
REDIS_URL=redis://localhost:6379

# ── LiveKit Media Server ─────────────────────────────────────────────
LIVEKIT_URL=wss://livekit.yourdomain.com
NEXT_PUBLIC_LIVEKIT_URL=wss://livekit.yourdomain.com
LIVEKIT_API_KEY=your-api-key
LIVEKIT_API_SECRET=your-api-secret
LIVEKIT_TOKEN_TTL=2h

# ── Room Settings ────────────────────────────────────────────────────
ROOM_EMPTY_TIMEOUT=300      # Seconds before empty room is deleted
MAX_PARTICIPANTS=50          # Max participants per room

# ── Security ─────────────────────────────────────────────────────────
ENCRYPTION_MASTER_KEY=32-character-secret-for-encryption

# ── AWS (Recording) ──────────────────────────────────────────────────
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=...
AWS_REGION=ap-south-1
AWS_S3_BUCKET_NAME=sherymeet-recordings
AWS_S3_REGION=ap-south-1

# ── Logging ──────────────────────────────────────────────────────────
LOG_LEVEL=info              # debug, info, warn, error
LOG_FORMAT=json             # json, pretty
```

### Kubernetes Deployment Config

```env
# .env.deploy (for K8s deployment scripts)

# ── Cluster ──────────────────────────────────────────────────────────
CLUSTER_NAME=sherymeet-cluster
AWS_REGION=ap-south-2
K8S_VERSION=1.31

# ── VPC (existing) ───────────────────────────────────────────────────
AWS_VPC_NAME=sherymeet-vpc

# ── Domains ──────────────────────────────────────────────────────────
LIVEKIT_DOMAIN=livekit.yourdomain.com
LIVEKIT_TURN_DOMAIN=turn.yourdomain.com
LIVEKIT_WHIP_DOMAIN=whip.yourdomain.com
LIVEKIT_WEBHOOK_DOMAIN=webhook.yourdomain.com

# ── Node Sizing ──────────────────────────────────────────────────────
NODE_INSTANCE_TYPE=c5.xlarge
NODE_COUNT=2
NODE_MIN=1
NODE_MAX=10

# ── ACM Certificate ──────────────────────────────────────────────────
ACM_CERTIFICATE_ARN=arn:aws:acm:region:account:certificate/xxx
```

---

## 9. Operational Knowledge

### Health Checks

```bash
# API health check
curl https://meet.yourdomain.com/api/health

# LiveKit health
curl https://livekit.yourdomain.com/healthcheck

# Kubernetes pod status
kubectl get pods -n livekit
kubectl get pods -l app=sherymeet

# View logs
kubectl logs -n livekit -l app.kubernetes.io/name=livekit --tail=100
kubectl logs -l app=sherymeet --tail=100
```

### Debugging

```bash
# SheryMeet container logs
docker logs sherymeet -f --tail=100

# Kubernetes pod logs
kubectl logs <pod-name> -f

# LiveKit server logs
kubectl logs -n livekit -l app.kubernetes.io/name=livekit -f

# Egress service logs
kubectl logs -n livekit -l app=egress -f

# Check recording status
kubectl exec -n livekit <livekit-pod> -- livekit-server egress list
```

### Common Issues & Solutions

| Issue                | Cause                 | Solution                                     |
| -------------------- | --------------------- | -------------------------------------------- |
| Token expired        | TTL exceeded          | Generate fresh token, check server time sync |
| Recording fails      | S3 permissions        | Check AWS credentials, bucket policy         |
| No video             | ICE failure           | Check TURN config, security groups           |
| WebSocket disconnect | Load balancer timeout | Increase idle timeout to 3600s               |
| Slow chat            | Rate limiting         | Check Redis, adjust limits                   |

### Monitoring Endpoints

| Metric             | Endpoint                     |
| ------------------ | ---------------------------- |
| App health         | `/api/health`                |
| Prometheus metrics | `:9090/metrics` (if enabled) |
| LiveKit metrics    | `livekit:7880/metrics`       |

### Backup & Recovery

```bash
# Export MongoDB
mongodump --uri "$MONGODB_URI" --out ./backup

# Import MongoDB
mongorestore --uri "$MONGODB_URI" ./backup

# S3 recordings are automatically retained
# Configure lifecycle policy for auto-deletion after X days
```

### Security Checklist

- [ ] API keys stored in secrets manager
- [ ] HTTPS enforced (redirect HTTP)
- [ ] CORS configured (allowed domains)
- [ ] Rate limiting enabled
- [ ] Audit logging enabled
- [ ] S3 bucket not public
- [ ] MongoDB network restricted
- [ ] LiveKit API secret rotated regularly

---

## Quick Reference

### API Endpoints

| Method | Endpoint                            | Auth | Purpose              |
| ------ | ----------------------------------- | ---- | -------------------- |
| POST   | `/api/v1/webinars/create`           | HMAC | Create meeting       |
| GET    | `/api/v1/webinars/{id}`             | HMAC | Get meeting details  |
| POST   | `/api/v1/webinars/{id}/registrants` | HMAC | Register participant |
| POST   | `/api/v1/webinars/end`              | HMAC | End meeting          |
| POST   | `/api/server/{id}/start`            | JWT  | Start meeting        |
| POST   | `/api/server/{id}/end`              | JWT  | End meeting          |
| POST   | `/api/server/{id}/recording`        | JWT  | Start recording      |
| DELETE | `/api/server/{id}/recording`        | JWT  | Stop recording       |

### Useful Commands

```bash
# Create API client
pnpm create-client

# Local development
pnpm dev

# Build for production
pnpm build

# Run production
pnpm start

# Deploy to K8s
cd .deployinfra/aws/kubernetes && ./deploy.sh

# Scale nodes
eksctl scale nodegroup --cluster sherymeet-cluster --name livekit-nodes --nodes 5
```

---

**Document Version:** 1.0  
**Last Updated:** October 2024
