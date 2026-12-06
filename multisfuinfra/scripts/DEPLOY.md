# Avirrav RTC - Production Deployment Guide

Complete checklist and instructions for deploying Avirrav RTC infrastructure on AWS.

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Configuration](#configuration)
3. [Deployment Steps](#deployment-steps)
4. [Security Groups & Ports](#security-groups--ports)
5. [TURN/TLS Setup](#turntls-setup)
6. [Verification Checklist](#verification-checklist)
7. [Operations](#operations)
8. [Maintenance](#maintenance)
9. [Troubleshooting](#troubleshooting)

---

## Prerequisites

### Local Machine Requirements

| Tool    | Version | Check Command       |
| ------- | ------- | ------------------- |
| AWS CLI | v2+     | `aws --version`     |
| Docker  | 20+     | `docker --version`  |
| Bash    | 4+      | `bash --version`    |
| jq      | 1.6+    | `jq --version`      |
| certbot | Latest  | `certbot --version` |

### AWS Requirements

- [ ] AWS Account with admin access
- [ ] AWS CLI configured (`aws configure` or `aws sso login`)
- [ ] Route 53 hosted zone for your domain
- [ ] Sufficient EC2 limits for your region:
  - SFU: m6i.8xlarge (min 2, max 50)
  - Ingress: m6i.2xlarge (min 1, max 5)
  - Egress: m6i.2xlarge (min 1, max 5)

### Verify AWS Access

```bash
# Check authentication
aws sts get-caller-identity

# Check region
aws configure get region
```

---

## Configuration

### Edit `config.sh`

```bash
cd infra/scripts
vim config.sh
```

### Required Settings

| Variable       | Description               | Example       |
| -------------- | ------------------------- | ------------- |
| `PROJECT_NAME` | Unique project identifier | `openmeet`    |
| `ENVIRONMENT`  | Deployment environment    | `production`  |
| `AWS_REGION`   | AWS region                | `ap-south-2`  |
| `DOMAIN_NAME`  | Your domain               | `avirrav.com` |

### Instance Types

| Service                 | Default     | Min Recommended |
| ----------------------- | ----------- | --------------- |
| `SFU_INSTANCE_TYPE`     | m6i.8xlarge | c5.2xlarge      |
| `INGRESS_INSTANCE_TYPE` | m6i.2xlarge | c5.xlarge       |
| `EGRESS_INSTANCE_TYPE`  | m6i.2xlarge | c5.xlarge       |

### Scaling Configuration

| Variable      | Default | Description                                 |
| ------------- | ------- | ------------------------------------------- |
| `SFU_MIN`     | 2       | Minimum SFU nodes (2+ for Redis clustering) |
| `SFU_MAX`     | 50      | Maximum SFU nodes                           |
| `INGRESS_MIN` | 1       | Minimum Ingress nodes                       |
| `INGRESS_MAX` | 5       | Maximum Ingress nodes                       |
| `EGRESS_MIN`  | 1       | Minimum Egress nodes                        |
| `EGRESS_MAX`  | 5       | Maximum Egress nodes                        |

### Webhooks (Optional)

```bash
# Space-separated list of webhook URLs
export WEBHOOK_URLS="https://api.example.com/webhooks/sfu https://backup.example.com/hooks"
```

---

## Deployment Steps

### Fresh Deployment

```bash
cd infra/scripts

# 1. Full infrastructure setup (VPC, SG, IAM, Redis, SSL, ALB, Services)
./avirrav --setup-services

# This runs all steps:
# - Creates VPC and subnets
# - Creates security groups
# - Creates IAM roles
# - Deploys Redis server
# - Requests SSL certificates
# - Creates Application Load Balancer
# - Builds and pushes Docker images to ECR
# - Creates Auto Scaling Groups
# - Launches SFU, Ingress, Egress servers
```

### Step-by-Step Deployment (Alternative)

```bash
# Run individual scripts in order
./00-setup-dns.sh        # Route 53 hosted zone
./01-vpc.sh              # VPC, subnets, NAT gateway
./02-security-groups.sh  # Security groups
./03-iam.sh              # IAM roles and profiles
./04-redis.sh            # Redis server
./05-route53.sh          # DNS records
./06-acm.sh              # SSL certificates
./07-alb.sh              # Application Load Balancer
./08-asg.sh              # Auto Scaling Groups
```

---

## Security Groups & Ports

### SFU Security Group

| Port        | Protocol | Source    | Purpose                        |
| ----------- | -------- | --------- | ------------------------------ |
| 7880        | TCP      | ALB SG    | WebSocket signaling            |
| 7881        | TCP      | 0.0.0.0/0 | WebRTC TCP fallback            |
| 50000-60000 | UDP      | 0.0.0.0/0 | WebRTC media                   |
| 3478        | UDP      | 0.0.0.0/0 | TURN/STUN                      |
| 3478        | TCP      | 0.0.0.0/0 | TURN/STUN                      |
| 5349        | TCP      | 0.0.0.0/0 | TURN/TLS (corporate firewalls) |
| 7882        | UDP      | SFU SG    | Inter-SFU relay (cascading)    |

### ALB Security Group

| Port | Protocol | Source    | Purpose                  |
| ---- | -------- | --------- | ------------------------ |
| 443  | TCP      | 0.0.0.0/0 | HTTPS                    |
| 80   | TCP      | 0.0.0.0/0 | HTTP (redirect to HTTPS) |

### Ingress Security Group

| Port | Protocol | Source    | Purpose        |
| ---- | -------- | --------- | -------------- |
| 1935 | TCP      | 0.0.0.0/0 | RTMP streaming |
| 8080 | TCP      | ALB SG    | WHIP endpoint  |
| 8081 | TCP      | ALB SG    | Health check   |

### Egress Security Group

| Port | Protocol | Source | Purpose      |
| ---- | -------- | ------ | ------------ |
| 8081 | TCP      | ALB SG | Health check |

### Redis Security Group

| Port | Protocol | Source     | Purpose            |
| ---- | -------- | ---------- | ------------------ |
| 6379 | TCP      | SFU SG     | Redis from SFU     |
| 6379 | TCP      | Ingress SG | Redis from Ingress |
| 6379 | TCP      | Egress SG  | Redis from Egress  |

### Verify Security Groups

```bash
# List all security groups
aws ec2 describe-security-groups --region $AWS_REGION \
    --filters "Name=group-name,Values=${NAME_PREFIX}-*" \
    --query 'SecurityGroups[*].{Name:GroupName,ID:GroupId}' --output table

# Check specific SG rules
aws ec2 describe-security-groups --region $AWS_REGION \
    --filters "Name=group-name,Values=${NAME_PREFIX}-sfu-sg" \
    --query 'SecurityGroups[0].IpPermissions[*].{Port:FromPort,Protocol:IpProtocol,Source:IpRanges[0].CidrIp}' \
    --output table
```

---

## TURN/TLS Setup

TURN/TLS enables WebRTC connections through strict corporate firewalls that block UDP.

### Prerequisites

- [ ] Domain DNS managed in Route 53 (for automatic cert validation)
- [ ] certbot installed with Route 53 plugin

```bash
# Install certbot (macOS)
brew install certbot
pip3 install certbot-dns-route53 "botocore[crt]"
```

### Generate Wildcard Certificate

```bash
# Create cert directories
mkdir -p ~/.certbot/config ~/.certbot/work ~/.certbot/logs

# Generate wildcard cert (automatic DNS validation via Route 53)
certbot certonly \
    --dns-route53 \
    -d "*.yourdomain.com" \
    -d "yourdomain.com" \
    --non-interactive \
    --agree-tos \
    --email admin@yourdomain.com \
    --config-dir ~/.certbot/config \
    --work-dir ~/.certbot/work \
    --logs-dir ~/.certbot/logs
```

### Store Certificate in SSM

```bash
# Store certificate (Advanced tier for large certs)
aws ssm put-parameter --region $AWS_REGION \
    --name "/${NAME_PREFIX}/turn/cert" \
    --value "$(cat ~/.certbot/config/live/yourdomain.com/fullchain.pem)" \
    --type SecureString \
    --tier Advanced \
    --overwrite

# Store private key
aws ssm put-parameter --region $AWS_REGION \
    --name "/${NAME_PREFIX}/turn/key" \
    --value "$(cat ~/.certbot/config/live/yourdomain.com/privkey.pem)" \
    --type SecureString \
    --tier Advanced \
    --overwrite
```

### Add Security Group Rule

```bash
# Add TCP 5349 if not already present
SFU_SG=$(aws ec2 describe-security-groups --region $AWS_REGION \
    --filters "Name=group-name,Values=${NAME_PREFIX}-sfu-sg" \
    --query 'SecurityGroups[0].GroupId' --output text)

aws ec2 authorize-security-group-ingress --region $AWS_REGION \
    --group-id "$SFU_SG" --protocol tcp --port 5349 --cidr 0.0.0.0/0
```

### Apply to Running Instances

```bash
# Update launch template
./avirrav --update-sfu-config

# Rolling refresh (zero downtime)
./avirrav --rolling-refresh sfu

# Monitor progress
./avirrav --refresh-status
```

### Verify TURN/TLS

```bash
# Check if port 5349 is open on SFU instances
# Get an SFU instance IP
SFU_IP=$(aws ec2 describe-instances --region $AWS_REGION \
    --filters "Name=tag:Name,Values=${NAME_PREFIX}-sfu" "Name=instance-state-name,Values=running" \
    --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)

# Test connection
nc -zv $SFU_IP 5349
```

---

## Verification Checklist

### Infrastructure

- [ ] VPC created with correct CIDR
- [ ] Public and private subnets in 2 AZs
- [ ] Internet Gateway attached
- [ ] NAT Gateway in public subnet (if using private subnets)
- [ ] Route tables configured

### Security

- [ ] All security groups created
- [ ] SFU ports: 7880, 7881, 3478 (TCP/UDP), 5349, 50000-60000
- [ ] ALB ports: 80, 443
- [ ] Redis accessible only from SFU/Ingress/Egress SGs

### Services

- [ ] Redis running and accessible
- [ ] ECR repositories created
- [ ] Docker images pushed to ECR
- [ ] SSL certificates issued and validated

### Load Balancer

- [ ] ALB created and healthy
- [ ] HTTPS listener on 443
- [ ] HTTP to HTTPS redirect
- [ ] Target groups healthy

### Auto Scaling

- [ ] SFU ASG running (min 2 instances)
- [ ] Ingress ASG running (min 1 instance)
- [ ] Egress ASG running (min 1 instance)
- [ ] Health checks passing

### DNS

- [ ] sfu.yourdomain.com → ALB
- [ ] turn.yourdomain.com → SFU instances (if separate)
- [ ] whip.yourdomain.com → Ingress (if needed)

### Quick Verification Commands

```bash
# Check all services status
./avirrav --check-services-status

# Check instance health
./avirrav --refresh-status

# Test SFU connectivity
curl -I https://sfu.yourdomain.com

# Check Redis
redis-cli -h <redis-ip> -a <password> ping
```

---

## Operations

### Update Services (Code Changes)

```bash
# Rebuild and push new images
./avirrav --rebuild-services

# Rolling refresh all services
./avirrav --rolling-refresh sfu
./avirrav --rolling-refresh ingress
./avirrav --rolling-refresh egress
```

### Update SFU Configuration

```bash
# After changing config.sh (webhooks, etc.)
./avirrav --update-sfu-config
./avirrav --rolling-refresh sfu
```

### Scale Services

```bash
# Edit config.sh to change SFU_MIN, SFU_MAX, etc.
# Then reconcile ASGs
./avirrav --reconcile-asg
```

### Monitor Services

```bash
# Check status
./avirrav --check-services-status

# Check refresh progress
./avirrav --refresh-status

# View CloudWatch logs
aws logs tail /aws/ec2/${NAME_PREFIX}-sfu --follow
```

### SSH to Instances

```bash
# Via SSM (recommended - no SSH key needed)
aws ssm start-session --target <instance-id>

# Get instance IDs
aws ec2 describe-instances --region $AWS_REGION \
    --filters "Name=tag:Name,Values=${NAME_PREFIX}-sfu" "Name=instance-state-name,Values=running" \
    --query 'Reservations[*].Instances[*].InstanceId' --output text
```

---

## Maintenance

### Certificate Renewal (Every 90 Days)

Let's Encrypt certificates expire every 90 days. Set a calendar reminder.

```bash
# Renew certificate
certbot renew \
    --config-dir ~/.certbot/config \
    --work-dir ~/.certbot/work \
    --logs-dir ~/.certbot/logs

# Update SSM parameters
aws ssm put-parameter --region $AWS_REGION \
    --name "/${NAME_PREFIX}/turn/cert" \
    --value "$(cat ~/.certbot/config/live/yourdomain.com/fullchain.pem)" \
    --type SecureString --tier Advanced --overwrite

aws ssm put-parameter --region $AWS_REGION \
    --name "/${NAME_PREFIX}/turn/key" \
    --value "$(cat ~/.certbot/config/live/yourdomain.com/privkey.pem)" \
    --type SecureString --tier Advanced --overwrite

# Rolling refresh to pick up new certs
./avirrav --rolling-refresh sfu
```

### API Key Rotation

```bash
# Generate new credentials
NEW_KEY="API$(openssl rand -hex 8)"
NEW_SECRET=$(openssl rand -base64 32 | tr -d '+/=')

# Update SSM (old key remains valid until refresh)
aws ssm put-parameter --region $AWS_REGION \
    --name "/${NAME_PREFIX}/livekit/api-key" \
    --value "$NEW_KEY" --type String --overwrite

aws ssm put-parameter --region $AWS_REGION \
    --name "/${NAME_PREFIX}/livekit/api-secret" \
    --value "$NEW_SECRET" --type SecureString --overwrite

# Update all services
./avirrav --update-sfu-config
./avirrav --rolling-refresh sfu
./avirrav --rolling-refresh ingress
./avirrav --rolling-refresh egress

# Update your applications with new credentials
echo "New API Key: $NEW_KEY"
echo "New API Secret: $NEW_SECRET"
```

### Backup & Disaster Recovery

```bash
# Export SSM parameters
aws ssm get-parameters-by-path --region $AWS_REGION \
    --path "/${NAME_PREFIX}/" --recursive --with-decryption \
    --query 'Parameters[*].{Name:Name,Value:Value}' > ssm-backup.json

# Store securely (encrypt before storing)
```

---

## Troubleshooting

### SFU Not Starting

```bash
# Check instance logs
aws ssm start-session --target <instance-id>
# Then on instance:
cat /var/log/user-data.log
docker logs sfu
```

### WebRTC Connection Failing

1. Check security group has UDP 50000-60000 open
2. Check TURN is enabled (UDP 3478)
3. For corporate networks, ensure TCP 5349 (TURN/TLS) is configured

```bash
# Test TURN connectivity
turnutils_stunclient turn.yourdomain.com
```

### Redis Connection Issues

```bash
# Check Redis is running
aws ec2 describe-instances --region $AWS_REGION \
    --filters "Name=tag:Name,Values=${NAME_PREFIX}-redis" \
    --query 'Reservations[0].Instances[0].{State:State.Name,IP:PrivateIpAddress}'

# Test from SFU instance
redis-cli -h <redis-ip> -a $(aws ssm get-parameter --name "/${NAME_PREFIX}/redis/auth" \
    --with-decryption --query 'Parameter.Value' --output text) ping
```

### Health Check Failures

```bash
# Check target group health
aws elbv2 describe-target-health --region $AWS_REGION \
    --target-group-arn $(aws elbv2 describe-target-groups --region $AWS_REGION \
        --names ${NAME_PREFIX}-sfu-tg --query 'TargetGroups[0].TargetGroupArn' --output text)
```

### Complete Teardown

```bash
# WARNING: This destroys all infrastructure
./avirrav --destroy
```

---

## Quick Reference

### CLI Commands

| Command                                 | Description                |
| --------------------------------------- | -------------------------- |
| `./avirrav --setup-services`            | Full deployment            |
| `./avirrav --rebuild-services`          | Rebuild and push images    |
| `./avirrav --rolling-refresh <service>` | Zero-downtime update       |
| `./avirrav --update-sfu-config`         | Update SFU launch template |
| `./avirrav --check-services-status`     | Check all services         |
| `./avirrav --refresh-status`            | Check refresh progress     |
| `./avirrav --reconcile-asg`             | Sync ASG with config       |
| `./avirrav --destroy`                   | Tear down everything       |

### SSM Parameters

| Parameter                            | Description                      |
| ------------------------------------ | -------------------------------- |
| `/${NAME_PREFIX}/livekit/api-key`    | API key                          |
| `/${NAME_PREFIX}/livekit/api-secret` | API secret (encrypted)           |
| `/${NAME_PREFIX}/redis/auth`         | Redis password (encrypted)       |
| `/${NAME_PREFIX}/turn/cert`          | TURN TLS certificate (encrypted) |
| `/${NAME_PREFIX}/turn/key`           | TURN TLS private key (encrypted) |

### DNS Records

| Record              | Type      | Target         |
| ------------------- | --------- | -------------- |
| sfu.yourdomain.com  | A (Alias) | ALB            |
| turn.yourdomain.com | A (Alias) | ALB or SFU IPs |
| whip.yourdomain.com | A (Alias) | ALB            |

---

## Support

- GitHub Issues: https://github.com/Avirrav/sfu/issues
- Documentation: https://docs.avirrav.com
