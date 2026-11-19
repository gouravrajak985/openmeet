#!/bin/bash
# 04-redis.sh - Create Redis on EC2

set -e
source "$(dirname "$0")/config.sh"

echo "=========================================="
echo "Creating Redis Instance"
echo "=========================================="

# ============================================================================
# CHECK IF EXISTS
# ============================================================================
echo ""
echo "--- CHECKING EXISTING ---"
EXISTING_REDIS=$(find_instances "$REDIS_INSTANCE_NAME")
if [ -n "$EXISTING_REDIS" ]; then
    echo "Redis instance already exists: $EXISTING_REDIS"
    # Get the IP
    REDIS_ENDPOINT=$(aws ec2 describe-instances \
        --instance-ids $EXISTING_REDIS \
        --query 'Reservations[0].Instances[0].PrivateIpAddress' \
        --output text 2>/dev/null | head -1)
    echo "Redis endpoint: $REDIS_ENDPOINT"
    echo "Skipping Redis creation"
    exit 0
fi

# Find dependencies
PRIVATE_SUBNET_1=$(find_subnet "$PRIVATE_SUBNET_1_NAME")
REDIS_SG=$(find_sg "$REDIS_SG_NAME")

if [ -z "$PRIVATE_SUBNET_1" ]; then
    echo "ERROR: Private subnet not found. Run 01-vpc.sh first."
    exit 1
fi
if [ -z "$REDIS_SG" ]; then
    echo "ERROR: Redis security group not found. Run 02-security-groups.sh first."
    exit 1
fi

# ============================================================================
# AMI
# ============================================================================
echo ""
echo "--- PREPARE ---"
echo "Fetching latest AMI..."
AMI_ID=$(aws ec2 describe-images \
    --owners amazon \
    --filters "Name=name,Values=al2023-ami-*-x86_64" "Name=state,Values=available" \
    --query 'sort_by(Images, &CreationDate)[-1].ImageId' \
    --output text)
echo "AMI: $AMI_ID"

echo "Generating Redis password..."
REDIS_AUTH=$(openssl rand -hex 16)
echo "Password generated"

# ============================================================================
# USERDATA
# ============================================================================
echo ""
echo "--- USERDATA ---"
echo "Creating Redis userdata..."
cat > /tmp/redis-userdata.sh << EOFUSERDATA
#!/bin/bash
yum update -y
yum install -y redis6

cat > /etc/redis6/redis6.conf << 'REDISCONF'
bind 0.0.0.0
port 6379
protected-mode yes
requirepass ${REDIS_AUTH}
maxmemory 512mb
maxmemory-policy noeviction
appendonly yes
appendfsync everysec
tcp-keepalive 60
client-output-buffer-limit pubsub 64mb 16mb 60
timeout 0
daemonize no
supervised systemd
loglevel notice
logfile /var/log/redis6/redis6.log
dir /var/lib/redis6
REDISCONF

systemctl enable redis6
systemctl start redis6
EOFUSERDATA
echo "Userdata created"

REDIS_USERDATA=$(base64 -i /tmp/redis-userdata.sh)

# ============================================================================
# INSTANCE
# ============================================================================
echo ""
echo "--- INSTANCE ---"
echo "Launching Redis instance (t3.small)..."
REDIS_INSTANCE_ID=$(aws ec2 run-instances \
    --image-id "$AMI_ID" \
    --instance-type "t3.small" \
    --subnet-id "$PRIVATE_SUBNET_1" \
    --security-group-ids "$REDIS_SG" \
    --user-data "$REDIS_USERDATA" \
    --metadata-options "HttpTokens=required,HttpPutResponseHopLimit=1" \
    --block-device-mappings '[{"DeviceName":"/dev/xvda","Ebs":{"VolumeSize":20,"VolumeType":"gp3","Encrypted":true,"DeleteOnTermination":true}}]' \
    --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=${REDIS_INSTANCE_NAME}},{Key=RedisAuth,Value=${REDIS_AUTH}}]" \
    --query 'Instances[0].InstanceId' \
    --output text)
echo "Instance launched: $REDIS_INSTANCE_ID"

echo "Waiting for instance to start..."
aws ec2 wait instance-running --instance-ids "$REDIS_INSTANCE_ID"
echo "Instance is running"

echo "Getting private IP..."
REDIS_ENDPOINT=$(aws ec2 describe-instances \
    --instance-ids "$REDIS_INSTANCE_ID" \
    --query 'Reservations[0].Instances[0].PrivateIpAddress' \
    --output text)
echo "Private IP: $REDIS_ENDPOINT"

# ============================================================================
# STATUS CHECKS
# ============================================================================
echo ""
echo "--- STATUS CHECKS ---"
echo "Waiting for instance status checks..."
aws ec2 wait instance-status-ok --instance-ids "$REDIS_INSTANCE_ID"
echo "Status checks passed"

echo "Waiting for Redis service (30s)..."
sleep 30
echo "Redis service should be ready"

echo ""
echo "=========================================="
echo "Redis Created!"
echo "=========================================="
echo "Instance: $REDIS_INSTANCE_ID"
echo "Endpoint: $REDIS_ENDPOINT:6379"
echo "Password stored in instance tag 'RedisAuth'"
