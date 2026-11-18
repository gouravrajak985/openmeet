#!/bin/bash
# 08-asg.sh - Create Launch Templates and Auto Scaling Groups

set -e
source "$(dirname "$0")/config.sh"

echo "=========================================="
echo "Creating SFU, Ingress, Egress Services"
echo "=========================================="

# Find dependencies
PRIVATE_SUBNET_1=$(find_subnet "$PRIVATE_SUBNET_1_NAME")
PRIVATE_SUBNET_2=$(find_subnet "$PRIVATE_SUBNET_2_NAME")
SFU_SG=$(find_sg "$SFU_SG_NAME")
INGRESS_SG=$(find_sg "$INGRESS_SG_NAME")
EGRESS_SG=$(find_sg "$EGRESS_SG_NAME")
SFU_TG_ARN=$(find_tg "$SFU_TG_NAME")
INGRESS_TG_ARN=$(find_tg "$INGRESS_TG_NAME")
EGRESS_TG_ARN=$(find_tg "$EGRESS_TG_NAME")

# Get Redis info
REDIS_INSTANCE=$(find_instances "$REDIS_INSTANCE_NAME" | head -1)
if [ -z "$REDIS_INSTANCE" ]; then
    echo "ERROR: Redis instance not found. Run 04-redis.sh first."
    exit 1
fi

REDIS_ENDPOINT=$(aws ec2 describe-instances \
    --instance-ids "$REDIS_INSTANCE" \
    --query 'Reservations[0].Instances[0].PrivateIpAddress' \
    --output text)
REDIS_AUTH=$(aws ec2 describe-tags \
    --filters "Name=resource-id,Values=$REDIS_INSTANCE" "Name=key,Values=RedisAuth" \
    --query 'Tags[0].Value' \
    --output text)

echo "Using Redis: $REDIS_ENDPOINT"

# Validation
if [ -z "$PRIVATE_SUBNET_1" ]; then
    echo "ERROR: Private subnets not found. Run 01-vpc.sh first."
    exit 1
fi
if [ -z "$SFU_SG" ]; then
    echo "ERROR: Security groups not found. Run 02-security-groups.sh first."
    exit 1
fi
if [ -z "$SFU_TG_ARN" ]; then
    echo "ERROR: Target groups not found. Run 07-alb.sh first."
    exit 1
fi

# Generate API credentials if not set
generate_api_credentials
echo "API Key: $API_KEY"

# Get latest Amazon Linux 2023 AMI
echo "Fetching latest AMI..."
AMI_ID=$(aws ec2 describe-images \
    --owners amazon \
    --filters "Name=name,Values=al2023-ami-*-x86_64" "Name=state,Values=available" \
    --query 'sort_by(Images, &CreationDate)[-1].ImageId' \
    --output text)
echo "AMI: $AMI_ID"

# ============================================================================
# SFU
# ============================================================================
echo ""
echo "--- SFU ---"

# Check if ASG exists
EXISTING_SFU_ASG=$(find_asg "$SFU_ASG_NAME")
if [ -n "$EXISTING_SFU_ASG" ]; then
    echo "SFU ASG already exists: $SFU_ASG_NAME"
else
    # Delete old launch template if exists
    aws ec2 delete-launch-template --launch-template-name "$SFU_LT_NAME" >/dev/null 2>&1 || true

    echo "Creating SFU userdata..."
    cat > /tmp/sfu-userdata.sh << EOF
#!/bin/bash
yum update -y
yum install -y docker jq
systemctl start docker
systemctl enable docker

TOKEN=\$(curl -X PUT "http://169.254.169.254/latest/api/token" -H "X-aws-ec2-metadata-token-ttl-seconds: 21600")
PRIVATE_IP=\$(curl -H "X-aws-ec2-metadata-token: \$TOKEN" http://169.254.169.254/latest/meta-data/local-ipv4)

mkdir -p /etc/avirrav
cat > /etc/avirrav/config.yaml << EOFCONFIG
port: 7880
rtc:
  port_range_start: 50000
  port_range_end: 60000
  tcp_port: 7881
  use_external_ip: true
  node_ip: \$PRIVATE_IP
redis:
  address: ${REDIS_ENDPOINT}:6379
  password: ${REDIS_AUTH}
  use_tls: false
relay:
  enabled: true
  rtp_port: 7882
signal_relay:
  retry_timeout: 30s
  min_retry_interval: 500ms
  max_retry_interval: 5s
  stream_buffer_size: 1000
psrpc:
  max_attempts: 5
  timeout: 5s
  backoff: 2s
  buffer_size: 1000
keys:
  ${API_KEY}: ${API_SECRET}
logging:
  level: info
  json: true
turn:
  enabled: true
  domain: ${TURN_DOMAIN}
  udp_port: 3478
  tcp_port: 3478
EOFCONFIG

docker pull ghcr.io/avirrav/sfu:latest
docker run -d --name sfu --restart always --network host \
  -v /etc/avirrav/config.yaml:/etc/livekit/config.yaml:ro \
  ghcr.io/avirrav/sfu:latest --config /etc/livekit/config.yaml
EOF
    SFU_USERDATA=$(base64 -i /tmp/sfu-userdata.sh)
    echo "SFU userdata created"

    echo "Creating SFU Launch Template..."
    aws ec2 create-launch-template \
        --launch-template-name "$SFU_LT_NAME" \
        --launch-template-data "{
            \"ImageId\": \"$AMI_ID\",
            \"InstanceType\": \"$SFU_INSTANCE_TYPE\",
            \"IamInstanceProfile\": {\"Name\": \"$SFU_PROFILE_NAME\"},
            \"SecurityGroupIds\": [\"$SFU_SG\"],
            \"UserData\": \"$SFU_USERDATA\",
            \"MetadataOptions\": {\"HttpTokens\": \"required\", \"HttpPutResponseHopLimit\": 1},
            \"BlockDeviceMappings\": [{\"DeviceName\": \"/dev/xvda\", \"Ebs\": {\"VolumeSize\": 30, \"VolumeType\": \"gp3\", \"Encrypted\": true, \"DeleteOnTermination\": true}}],
            \"TagSpecifications\": [{\"ResourceType\": \"instance\", \"Tags\": [{\"Key\": \"Name\", \"Value\": \"$SFU_INSTANCE_NAME\"}]}]
        }" >/dev/null
    echo "SFU Launch Template created"

    echo "Creating SFU Auto Scaling Group..."
    aws autoscaling create-auto-scaling-group \
        --auto-scaling-group-name "$SFU_ASG_NAME" \
        --launch-template "LaunchTemplateName=$SFU_LT_NAME,Version=\$Latest" \
        --min-size "$SFU_MIN" --max-size "$SFU_MAX" --desired-capacity "$SFU_MIN" \
        --vpc-zone-identifier "$PRIVATE_SUBNET_1,$PRIVATE_SUBNET_2" \
        --target-group-arns "$SFU_TG_ARN" \
        --health-check-type ELB --health-check-grace-period 300 \
        --tags "Key=Name,Value=$SFU_INSTANCE_NAME,PropagateAtLaunch=true"
    echo "SFU ASG created (min: $SFU_MIN, max: $SFU_MAX)"

    echo "Creating SFU scaling policies..."
    aws autoscaling put-scaling-policy --auto-scaling-group-name "$SFU_ASG_NAME" \
        --policy-name "${NAME_PREFIX}-sfu-scale-up" --policy-type SimpleScaling \
        --adjustment-type ChangeInCapacity --scaling-adjustment 1 --cooldown 300 >/dev/null
    aws autoscaling put-scaling-policy --auto-scaling-group-name "$SFU_ASG_NAME" \
        --policy-name "${NAME_PREFIX}-sfu-scale-down" --policy-type SimpleScaling \
        --adjustment-type ChangeInCapacity --scaling-adjustment -1 --cooldown 300 >/dev/null
    echo "SFU scaling policies created"
fi

# ============================================================================
# INGRESS
# ============================================================================
echo ""
echo "--- INGRESS ---"

EXISTING_INGRESS_ASG=$(find_asg "$INGRESS_ASG_NAME")
if [ -n "$EXISTING_INGRESS_ASG" ]; then
    echo "Ingress ASG already exists: $INGRESS_ASG_NAME"
else
    aws ec2 delete-launch-template --launch-template-name "$INGRESS_LT_NAME" >/dev/null 2>&1 || true

    echo "Creating Ingress userdata..."
    cat > /tmp/ingress-userdata.sh << EOF
#!/bin/bash
yum update -y
yum install -y docker jq
systemctl start docker
systemctl enable docker

mkdir -p /etc/avirrav
cat > /etc/avirrav/ingress-config.yaml << EOFCONFIG
api_key: ${API_KEY}
api_secret: ${API_SECRET}
ws_url: wss://${SFU_DOMAIN}
redis:
  address: ${REDIS_ENDPOINT}:6379
  password: ${REDIS_AUTH}
  use_tls: false
rtmp_port: 1935
whip_port: 8080
health_port: 8081
logging:
  level: info
  json: true
EOFCONFIG

docker pull ghcr.io/avirrav/ingress:latest
docker run -d --name ingress --restart always --network host \
  -v /etc/avirrav/ingress-config.yaml:/etc/ingress/config.yaml:ro \
  ghcr.io/avirrav/ingress:latest --config /etc/ingress/config.yaml
EOF
    INGRESS_USERDATA=$(base64 -i /tmp/ingress-userdata.sh)
    echo "Ingress userdata created"

    echo "Creating Ingress Launch Template..."
    aws ec2 create-launch-template \
        --launch-template-name "$INGRESS_LT_NAME" \
        --launch-template-data "{
            \"ImageId\": \"$AMI_ID\",
            \"InstanceType\": \"$INGRESS_INSTANCE_TYPE\",
            \"IamInstanceProfile\": {\"Name\": \"$INGRESS_PROFILE_NAME\"},
            \"SecurityGroupIds\": [\"$INGRESS_SG\"],
            \"UserData\": \"$INGRESS_USERDATA\",
            \"MetadataOptions\": {\"HttpTokens\": \"required\", \"HttpPutResponseHopLimit\": 1},
            \"BlockDeviceMappings\": [{\"DeviceName\": \"/dev/xvda\", \"Ebs\": {\"VolumeSize\": 30, \"VolumeType\": \"gp3\", \"Encrypted\": true, \"DeleteOnTermination\": true}}],
            \"TagSpecifications\": [{\"ResourceType\": \"instance\", \"Tags\": [{\"Key\": \"Name\", \"Value\": \"$INGRESS_INSTANCE_NAME\"}]}]
        }" >/dev/null
    echo "Ingress Launch Template created"

    echo "Creating Ingress Auto Scaling Group..."
    aws autoscaling create-auto-scaling-group \
        --auto-scaling-group-name "$INGRESS_ASG_NAME" \
        --launch-template "LaunchTemplateName=$INGRESS_LT_NAME,Version=\$Latest" \
        --min-size "$INGRESS_MIN" --max-size "$INGRESS_MAX" --desired-capacity "$INGRESS_MIN" \
        --vpc-zone-identifier "$PRIVATE_SUBNET_1,$PRIVATE_SUBNET_2" \
        --target-group-arns "$INGRESS_TG_ARN" \
        --health-check-type ELB --health-check-grace-period 300 \
        --tags "Key=Name,Value=$INGRESS_INSTANCE_NAME,PropagateAtLaunch=true"
    echo "Ingress ASG created (min: $INGRESS_MIN, max: $INGRESS_MAX)"
fi

# ============================================================================
# EGRESS
# ============================================================================
echo ""
echo "--- EGRESS ---"

EXISTING_EGRESS_ASG=$(find_asg "$EGRESS_ASG_NAME")
if [ -n "$EXISTING_EGRESS_ASG" ]; then
    echo "Egress ASG already exists: $EGRESS_ASG_NAME"
else
    aws ec2 delete-launch-template --launch-template-name "$EGRESS_LT_NAME" >/dev/null 2>&1 || true

    echo "Creating Egress userdata..."
    cat > /tmp/egress-userdata.sh << EOF
#!/bin/bash
yum update -y
yum install -y docker jq
systemctl start docker
systemctl enable docker

mkdir -p /etc/avirrav
cat > /etc/avirrav/egress-config.yaml << EOFCONFIG
api_key: ${API_KEY}
api_secret: ${API_SECRET}
ws_url: wss://${SFU_DOMAIN}
redis:
  address: ${REDIS_ENDPOINT}:6379
  password: ${REDIS_AUTH}
  use_tls: false
health_port: 8081
logging:
  level: info
  json: true
EOFCONFIG

docker pull ghcr.io/avirrav/egress:latest
docker run -d --name egress --restart always --network host --shm-size=2gb \
  -v /etc/avirrav/egress-config.yaml:/etc/egress/config.yaml:ro \
  ghcr.io/avirrav/egress:latest --config /etc/egress/config.yaml
EOF
    EGRESS_USERDATA=$(base64 -i /tmp/egress-userdata.sh)
    echo "Egress userdata created"

    echo "Creating Egress Launch Template..."
    aws ec2 create-launch-template \
        --launch-template-name "$EGRESS_LT_NAME" \
        --launch-template-data "{
            \"ImageId\": \"$AMI_ID\",
            \"InstanceType\": \"$EGRESS_INSTANCE_TYPE\",
            \"IamInstanceProfile\": {\"Name\": \"$EGRESS_PROFILE_NAME\"},
            \"SecurityGroupIds\": [\"$EGRESS_SG\"],
            \"UserData\": \"$EGRESS_USERDATA\",
            \"MetadataOptions\": {\"HttpTokens\": \"required\", \"HttpPutResponseHopLimit\": 1},
            \"BlockDeviceMappings\": [{\"DeviceName\": \"/dev/xvda\", \"Ebs\": {\"VolumeSize\": 50, \"VolumeType\": \"gp3\", \"Encrypted\": true, \"DeleteOnTermination\": true}}],
            \"TagSpecifications\": [{\"ResourceType\": \"instance\", \"Tags\": [{\"Key\": \"Name\", \"Value\": \"$EGRESS_INSTANCE_NAME\"}]}]
        }" >/dev/null
    echo "Egress Launch Template created"

    echo "Creating Egress Auto Scaling Group..."
    aws autoscaling create-auto-scaling-group \
        --auto-scaling-group-name "$EGRESS_ASG_NAME" \
        --launch-template "LaunchTemplateName=$EGRESS_LT_NAME,Version=\$Latest" \
        --min-size "$EGRESS_MIN" --max-size "$EGRESS_MAX" --desired-capacity "$EGRESS_MIN" \
        --vpc-zone-identifier "$PRIVATE_SUBNET_1,$PRIVATE_SUBNET_2" \
        --target-group-arns "$EGRESS_TG_ARN" \
        --health-check-type ELB --health-check-grace-period 300 \
        --tags "Key=Name,Value=$EGRESS_INSTANCE_NAME,PropagateAtLaunch=true"
    echo "Egress ASG created (min: $EGRESS_MIN, max: $EGRESS_MAX)"
fi

# ============================================================================
# HEALTH CHECKS
# ============================================================================
echo ""
echo "--- HEALTH CHECKS ---"
echo "Waiting for instances to be healthy (timeout: 5 min)..."

wait_for_healthy() {
    local tg_arn="$1"
    local min_count="$2"
    local name="$3"
    local timeout=300
    local elapsed=0

    while [ $elapsed -lt $timeout ]; do
        local result=$(aws elbv2 describe-target-health --target-group-arn "$tg_arn" \
            --query 'TargetHealthDescriptions' --output json 2>/dev/null || echo "[]")

        local total=$(echo "$result" | jq 'length' 2>/dev/null || echo "0")
        local healthy=$(echo "$result" | jq '[.[] | select(.TargetHealth.State=="healthy")] | length' 2>/dev/null || echo "0")

        if [ "$healthy" -ge "$min_count" ]; then
            echo "$name: $healthy/$min_count healthy ✓"
            return 0
        fi

        local reason=$(echo "$result" | jq -r '.[0].TargetHealth.Reason // "launching"' 2>/dev/null)
        echo "$name: $healthy/$min_count healthy ($reason)"
        sleep 15
        elapsed=$((elapsed + 15))
    done

    echo "$name: Timeout (continuing)"
    return 0
}

wait_for_healthy "$SFU_TG_ARN" "$SFU_MIN" "SFU"
wait_for_healthy "$INGRESS_TG_ARN" "$INGRESS_MIN" "Ingress"
wait_for_healthy "$EGRESS_TG_ARN" "$EGRESS_MIN" "Egress"

echo ""
echo "=========================================="
echo "All Services Created!"
echo "=========================================="
echo "SFU:     $SFU_MIN instance(s)"
echo "Ingress: $INGRESS_MIN instance(s)"
echo "Egress:  $EGRESS_MIN instance(s)"
echo ""
echo "API Key:    $API_KEY"
echo "API Secret: $API_SECRET"
