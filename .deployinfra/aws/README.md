# AWS Deployment Scripts

All scripts should be run from the **project root** directory.

---

## Quick Reference

| Task | Command |
|------|---------|
| Build & push Docker image | `bash .deployinfra/aws/aws.ecr.sh` |
| Deploy with ASG (rolling update) | `bash .deployinfra/aws/asg.sh --refresh` |
| Check deployment status | `bash .deployinfra/aws/asg.sh --status` |
| Update secrets | `bash .deployinfra/aws/secrets.sh` |
| Single instance deploy | `bash .deployinfra/aws/sm.sh` |

---

## Scripts

### `aws.ecr.sh` — Build & Push Docker Image

Builds the Docker image and pushes it to AWS ECR.

```bash
bash .deployinfra/aws/aws.ecr.sh
```

**What it does:**
1. Checks AWS CLI and Docker are installed
2. Gets AWS account ID
3. Creates ECR repository if it doesn't exist
4. Builds Docker image with production settings
5. Tags and pushes to ECR

**Environment variables (in script):**
- `AWS_REGION` — AWS region (default: `ap-south-1`)
- `REPO_NAME` — ECR repository name (default: `sherymeet-app`)
- `IMAGE_TAG` — Docker tag (default: `latest`)

---

### `asg.sh` — Auto Scaling Group Management

Manages the Auto Scaling Group for zero-downtime deployments.

```bash
# Create/verify ASG infrastructure
bash .deployinfra/aws/asg.sh

# Zero-downtime rolling update (pull latest image)
bash .deployinfra/aws/asg.sh --refresh

# Check current status
bash .deployinfra/aws/asg.sh --status
```

| Flag | Description |
|------|-------------|
| *(none)* | Create or verify ASG, ALB, target groups, launch template |
| `--refresh` | Rolling replacement of all instances with latest image |
| `--status` | Show instances, health, scaling state, and last refresh |
| `--help` | Show help |

**Environment variables (from `.env.deploy`):**
- `SHERYMEET_ASG_MIN` — Minimum instances (default: 2)
- `SHERYMEET_ASG_MAX` — Maximum instances (default: 20)
- `SHERYMEET_CPU_TARGET` — CPU % target for scaling (default: 60)
- `SHERYMEET_REQUESTS_PER_TARGET` — Requests/sec per instance for scaling (default: 30)
- `SHERYMEET_ASG_NAME` — ASG name
- `SHERYMEET_ALB_NAME` — Load balancer name
- `SHERYMEET_TG_NAME` — Target group name

**Auto-scaling behavior:**
- Scales OUT when avg CPU > `CPU_TARGET` or requests > `REQUESTS_PER_TARGET`/sec
- Scales IN automatically when load drops (with cooldown)
- CloudWatch alarms created: `{ASG_NAME}-cpu-high`, `{ASG_NAME}-cpu-low`, `{ASG_NAME}-requests-high`

---

### `sm.sh` — Single Instance Management

Manages a single EC2 instance deployment (non-ASG).

```bash
# Create/start single instance
bash .deployinfra/aws/sm.sh

# Terminate and recreate instance
bash .deployinfra/aws/sm.sh --redeploy

# Update running instance (pull latest image)
bash .deployinfra/aws/sm.sh --update

# Delete/terminate instance
bash .deployinfra/aws/sm.sh --delete
```

| Flag | Description |
|------|-------------|
| *(none)* | Create instance if not exists, or show status |
| `--redeploy` | Terminate and recreate instance from scratch |
| `--update` | Pull latest Docker image on running instance |
| `--delete` | Terminate the instance |
| `--help` | Show help |

---

### `secrets.sh` — AWS Secrets Manager

Syncs environment variables to AWS Secrets Manager.

```bash
# Sync .env to Secrets Manager
bash .deployinfra/aws/secrets.sh

# Use custom env file
bash .deployinfra/aws/secrets.sh --env-file .env.production

# Use custom secret name
bash .deployinfra/aws/secrets.sh --name myapp/prod
```

| Flag | Description |
|------|-------------|
| `--env-file <path>` | Path to env file (default: `.env`) |
| `--name <name>` | Secret name in AWS (default: from `AWS_SECRET_MANAGER_NAME`) |
| `--region <region>` | AWS region override |

---

### `lk.sh` — LiveKit Server Setup

Deploys LiveKit media server on EC2.

```bash
bash .deployinfra/aws/lk.sh
```

**Environment variables:**
- `LIVEKIT_DOMAIN` — Domain for LiveKit
- `LIVEKIT_TURN_DOMAIN` — TURN server domain
- `LIVEKIT_INSTANCE_TYPE` — EC2 instance type
- `LIVEKIT_INSTANCE_NAME` — Instance name tag

---

### `rd.sh` — Redis Server Setup

Deploys Redis server on EC2.

```bash
bash .deployinfra/aws/rd.sh
```

**Environment variables:**
- `REDIS_INSTANCE_TYPE` — EC2 instance type
- `REDIS_INSTANCE_NAME` — Instance name tag
- `REDIS_PASSWORD` — Redis auth password

---

### `csg.sh` — Create Security Groups

Creates security groups for LiveKit, SheryMeet, and Redis.

```bash
bash .deployinfra/aws/csg.sh
```

**Environment variables:**
- `LIVEKIT_SECURITY_GROUP_NAME`
- `SHERYMEET_SECURITY_GROUP_NAME`
- `REDIS_SECURITY_GROUP_NAME`

---

### `destroy.sh` — Cleanup Resources

Terminates instances and deletes security groups.

```bash
bash .deployinfra/aws/destroy.sh
```

**Warning:** This is destructive. Use with caution.

---

## Typical Deployment Workflow

### Initial Setup
```bash
# 1. Create security groups
bash .deployinfra/aws/csg.sh

# 2. Deploy Redis
bash .deployinfra/aws/rd.sh

# 3. Deploy LiveKit
bash .deployinfra/aws/lk.sh

# 4. Sync secrets
bash .deployinfra/aws/secrets.sh

# 5. Build and push image
bash .deployinfra/aws/aws.ecr.sh

# 6. Create ASG infrastructure
bash .deployinfra/aws/asg.sh
```

### Update Deployment (New Code)
```bash
# 1. Build and push new image
bash .deployinfra/aws/aws.ecr.sh

# 2. Rolling update (zero downtime)
bash .deployinfra/aws/asg.sh --refresh

# 3. Monitor progress
bash .deployinfra/aws/asg.sh --status
```

### Update Environment Variables
```bash
# 1. Edit .env file

# 2. Sync to Secrets Manager
bash .deployinfra/aws/secrets.sh

# 3. Refresh instances to pick up new secrets
bash .deployinfra/aws/asg.sh --refresh
```
