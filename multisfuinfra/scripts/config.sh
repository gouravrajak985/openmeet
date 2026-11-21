#!/bin/bash
# config.sh - Configuration variables for Avirrav RTC infrastructure

# ============================================================================
# EDIT THESE VALUES
# ============================================================================

export PROJECT_NAME="sherymeet"
export ENVIRONMENT="production"
export AWS_REGION="ap-south-2"
export DOMAIN_NAME="avirrav.com"

# VPC CIDR
export VPC_CIDR="10.0.0.0/16"
export PUBLIC_SUBNET_1_CIDR="10.0.1.0/24"
export PUBLIC_SUBNET_2_CIDR="10.0.2.0/24"
export PRIVATE_SUBNET_1_CIDR="10.0.10.0/24"
export PRIVATE_SUBNET_2_CIDR="10.0.11.0/24"

# Instance types
# c6i.large (2 vCPU, 4 GB, 0.78 Gbps baseline, ~$0.085/h): load-tested with node-load
# routing (sherymeet-sfu 57d6f406): a 1,000-viewer webinar with 3 students on camera
# runs on 6 nodes at 50-59% CPU, and on 5 at ~70% after losing one. Was 2x c6i.2xlarge.
export SFU_INSTANCE_TYPE="c6i.large"
export INGRESS_INSTANCE_TYPE="m6i.2xlarge"
export EGRESS_INSTANCE_TYPE="m6i.2xlarge"

# Scaling
# SFU_MIN=2 ensures multi-node PSRPC via Redis (single-node local bus has streaming issues)
# 2 x c6i.large: about 440 viewers of a webinar with students on camera (~220 per node
# at 60% CPU), more for lighter rooms (up to 300 per node). No autoscaling policy: raise
# SFU_MIN before bigger events (a 1,000-viewer webinar needs 6).
export SFU_MIN=2
export SFU_MAX=50

# Cascading SFU (relay): rooms span nodes; the host's media is relayed between
# nodes once (UDP SFU_RELAY_PORT, open only between SFU nodes).
# Placement: each node gets a load score, the highest of
#   participants (all rooms) / SFU_RELAY_MAX_PER_NODE, CPU / SFU_CPU_LOAD_LIMIT,
#   bytes/s / SFU_LIMIT_BYTES_PER_SEC.
# A room stays on its nodes below 0.8, then goes to the least loaded node; at 1 a
# node takes no new participants. Counts are in Redis (relay:nodeload), updated on
# every join and leave.
# After changing: update-sfu-config, then a rolling refresh OUTSIDE class hours
# (old and new nodes must not share a live class while relay is being switched on).
export SFU_RELAY_ENABLED=true
export SFU_RELAY_PORT=7890
export SFU_RELAY_MAX_PER_NODE=300
export SFU_CPU_LOAD_LIMIT=0.6
# safety net under the c6i.large's 0.78 Gbit/s baseline (80 MB/s = 640 Mbit/s)
export SFU_LIMIT_BYTES_PER_SEC=80000000
# ALB health check of the SFU target group: a dead node is taken out after
# interval x count (~20 s); the app's auto-rejoin then lands on a live node.
export SFU_HEALTH_INTERVAL=10
export SFU_UNHEALTHY_COUNT=2
# Ingress (RTMP/WHIP) is not used by the app for now: no servers. Set back to 1/5 to re-enable.
export INGRESS_MIN=0
export INGRESS_MAX=0
export EGRESS_MIN=1
export EGRESS_MAX=5

# LiveKit webhooks (SFU). Space-separated list of URLs; every room, participant,
# track, ingress and egress event is POSTed to each one, signed with the API key.
# Empty = webhooks off. No limit on the count.
# Example: export WEBHOOK_URLS="https://api.example.com/api/webhooks/webhooks/sfu https://hooks.example.com/lk"
# After changing: run update-sfu-config, then rolling-refresh sfu (zero downtime).
export WEBHOOK_URLS="https://api.openmeet.avirrav.com/api/webhooks/sfu https://lodging-explosion-courts-besides.trycloudflare.com/api/webhooks/sfu https://sherymeet.pugly.in/api/webhooks/livekit"

# ============================================================================
# AUTO-GENERATED NAMES (don't edit)
# ============================================================================

export NAME_PREFIX="${PROJECT_NAME}-${ENVIRONMENT}"

# Subdomains
export SFU_DOMAIN="sfu.${DOMAIN_NAME}"
export WHIP_DOMAIN="whip.${DOMAIN_NAME}"
export TURN_DOMAIN="turn.${DOMAIN_NAME}"   # shared fallback name: one entry per running SFU node

# TURN per node. At boot each SFU node registers its own DNS name
# ${TURN_NODE_PREFIX}<instance-id>.DOMAIN_NAME -> its public IP, and advertises that
# name, so a student's TURN connection always reaches the node hosting their room
# (LiveKit only relays to media ports on its own host). No Elastic IPs: this works
# with zero-downtime refreshes, where new nodes boot while the old ones still run.
# Each node also adds itself to TURN_DOMAIN (multi-value, one entry per node).
# `setup-turn` lists these records and removes entries of nodes that are gone.
export TURN_NODE_PREFIX="turn-"
export TURN_DNS_TTL=60
# TURN/TLS on 443: strict college/office firewalls only allow outbound TCP 443.
export TURN_TLS_PORT=443
export EGRESS_DOMAIN="egress.${DOMAIN_NAME}"

# Resource Names (used for tagging and discovery)
# The network reuses the existing Hyderabad VPC (vpc-04d03167204de5c6e, formerly "my-vpc").
# Its pre-existing IGW, public subnets and main route table were re-tagged to the names
# below; live LiveKit/Redis/app servers run in the public-1 subnet.
export VPC_NAME="sherymeetvpc"
export IGW_NAME="${NAME_PREFIX}-igw"
export NAT_NAME="${NAME_PREFIX}-nat"
export NAT_EIP_NAME="${NAME_PREFIX}-nat-eip"
export PUBLIC_SUBNET_1_NAME="${NAME_PREFIX}-public-1"
export PUBLIC_SUBNET_2_NAME="${NAME_PREFIX}-public-2"
export PRIVATE_SUBNET_1_NAME="${NAME_PREFIX}-private-1"
export PRIVATE_SUBNET_2_NAME="${NAME_PREFIX}-private-2"
export PUBLIC_RT_NAME="${NAME_PREFIX}-public-rt"   # VPC main route table (IPv4 + IPv6 → IGW)
export PRIVATE_RT_NAME="${NAME_PREFIX}-private-rt"

# Security Group Names
export ALB_SG_NAME="${NAME_PREFIX}-alb-sg"
export SFU_SG_NAME="${NAME_PREFIX}-sfu-sg"
export INGRESS_SG_NAME="${NAME_PREFIX}-ingress-sg"
export EGRESS_SG_NAME="${NAME_PREFIX}-egress-sg"
export REDIS_SG_NAME="${NAME_PREFIX}-redis-sg"

# IAM Names
export SFU_ROLE_NAME="${NAME_PREFIX}-sfu-role"
export SFU_PROFILE_NAME="${NAME_PREFIX}-sfu-profile"
export INGRESS_ROLE_NAME="${NAME_PREFIX}-ingress-role"
export INGRESS_PROFILE_NAME="${NAME_PREFIX}-ingress-profile"
export EGRESS_ROLE_NAME="${NAME_PREFIX}-egress-role"
export EGRESS_PROFILE_NAME="${NAME_PREFIX}-egress-profile"

# Instance Names
export REDIS_INSTANCE_NAME="${NAME_PREFIX}-redis"
export SFU_INSTANCE_NAME="${NAME_PREFIX}-sfu"
export INGRESS_INSTANCE_NAME="${NAME_PREFIX}-ingress"
export EGRESS_INSTANCE_NAME="${NAME_PREFIX}-egress"

# ALB Names
# Matches the live load balancer (renamed from "${NAME_PREFIX}-alb", which no longer exists).
export ALB_NAME="${NAME_PREFIX}-sfu-alb"
export SFU_TG_NAME="${NAME_PREFIX}-sfu-tg"
export INGRESS_TG_NAME="${NAME_PREFIX}-ingr-tg"   # target group names max 32 chars ("-ingress-tg" is 33)
export EGRESS_TG_NAME="${NAME_PREFIX}-egress-tg"

# Launch Template Names
export SFU_LT_NAME="${NAME_PREFIX}-sfu-lt"
export INGRESS_LT_NAME="${NAME_PREFIX}-ingress-lt"
export EGRESS_LT_NAME="${NAME_PREFIX}-egress-lt"

# ASG Names
export SFU_ASG_NAME="${NAME_PREFIX}-sfu-asg"
export INGRESS_ASG_NAME="${NAME_PREFIX}-ingress-asg"
export EGRESS_ASG_NAME="${NAME_PREFIX}-egress-asg"

# ECR Repository Names
export SFU_ECR_REPO="${NAME_PREFIX}-sfu"
export INGRESS_ECR_REPO="${NAME_PREFIX}-ingress"
export EGRESS_ECR_REPO="${NAME_PREFIX}-egress"

# Source Code Paths (relative to infra/scripts)
export SFU_SRC_PATH="../../../sherymeet-sfu"   # the SFU fork repo, next to this repo
export INGRESS_SRC_PATH="../../../sherymeet-ingress"   # ingress fork repo, next to this repo
export EGRESS_SRC_PATH="../../../sherymeet-egress"     # egress fork repo, next to this repo

# ============================================================================
# HELPER FUNCTIONS
# ============================================================================

# Get AZs for the region
get_azs() {
    aws ec2 describe-availability-zones \
        --region "$AWS_REGION" \
        --query 'AvailabilityZones[0:2].ZoneName' \
        --output text
}

# Generate API credentials (only if not already set)
generate_api_credentials() {
    if [ -z "$API_KEY" ]; then
        export API_KEY="API$(openssl rand -hex 8)"
    fi
    if [ -z "$API_SECRET" ]; then
        export API_SECRET=$(openssl rand -base64 32 | tr -d '+/=')
    fi
}

# Source finder functions
SCRIPT_DIR="$(dirname "${BASH_SOURCE[0]}")"
if [ -f "$SCRIPT_DIR/lib/finder.sh" ]; then
    source "$SCRIPT_DIR/lib/finder.sh"
fi

echo "Configuration loaded: $NAME_PREFIX"
echo "Region: $AWS_REGION | Domain: $DOMAIN_NAME"
