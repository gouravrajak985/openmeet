#!/bin/bash
# 02-security-groups.sh - Create Security Groups

set -e
source "$(dirname "$0")/config.sh"

echo "=========================================="
echo "Creating Security Groups"
echo "=========================================="

# Find VPC
VPC_ID=$(find_vpc "$VPC_NAME")
if [ -z "$VPC_ID" ]; then
    echo "ERROR: VPC '$VPC_NAME' not found. Run 01-vpc.sh first."
    exit 1
fi
echo "Using VPC: $VPC_ID"

# ============================================================================
# ALB SECURITY GROUP
# ============================================================================
echo ""
echo "--- ALB SECURITY GROUP ---"
ALB_SG=$(find_sg "$ALB_SG_NAME")
if [ -n "$ALB_SG" ]; then
    echo "ALB SG already exists: $ALB_SG"
else
    echo "Creating ALB Security Group..."
    ALB_SG=$(aws ec2 create-security-group \
        --group-name "$ALB_SG_NAME" \
        --description "ALB security group" \
        --vpc-id "$VPC_ID" \
        --query 'GroupId' \
        --output text)
    aws ec2 create-tags --resources "$ALB_SG" --tags "Key=Name,Value=${ALB_SG_NAME}" >/dev/null
    echo "ALB SG created: $ALB_SG"

    echo "Adding HTTPS (443) rule..."
    aws ec2 authorize-security-group-ingress --group-id "$ALB_SG" --protocol tcp --port 443 --cidr 0.0.0.0/0 >/dev/null
    echo "Adding HTTP (80) rule..."
    aws ec2 authorize-security-group-ingress --group-id "$ALB_SG" --protocol tcp --port 80 --cidr 0.0.0.0/0 >/dev/null
    echo "ALB rules added"
fi

# ============================================================================
# SFU SECURITY GROUP
# ============================================================================
echo ""
echo "--- SFU SECURITY GROUP ---"
SFU_SG=$(find_sg "$SFU_SG_NAME")
if [ -n "$SFU_SG" ]; then
    echo "SFU SG already exists: $SFU_SG"
else
    echo "Creating SFU Security Group..."
    SFU_SG=$(aws ec2 create-security-group \
        --group-name "$SFU_SG_NAME" \
        --description "SFU security group" \
        --vpc-id "$VPC_ID" \
        --query 'GroupId' \
        --output text)
    aws ec2 create-tags --resources "$SFU_SG" --tags "Key=Name,Value=${SFU_SG_NAME}" >/dev/null
    echo "SFU SG created: $SFU_SG"

    echo "Adding HTTP (7880) from ALB..."
    aws ec2 authorize-security-group-ingress --group-id "$SFU_SG" --protocol tcp --port 7880 --source-group "$ALB_SG" >/dev/null
    echo "Adding TCP (7881) for WebRTC..."
    aws ec2 authorize-security-group-ingress --group-id "$SFU_SG" --protocol tcp --port 7881 --cidr 0.0.0.0/0 >/dev/null
    echo "Adding UDP (50000-60000) for media..."
    aws ec2 authorize-security-group-ingress --group-id "$SFU_SG" --protocol udp --port 50000-60000 --cidr 0.0.0.0/0 >/dev/null
    echo "Adding UDP (3478) for TURN..."
    aws ec2 authorize-security-group-ingress --group-id "$SFU_SG" --protocol udp --port 3478 --cidr 0.0.0.0/0 >/dev/null
    echo "Adding TCP (3478) for TURN..."
    aws ec2 authorize-security-group-ingress --group-id "$SFU_SG" --protocol tcp --port 3478 --cidr 0.0.0.0/0 >/dev/null
    echo "Adding UDP (7882) for inter-SFU relay..."
    aws ec2 authorize-security-group-ingress --group-id "$SFU_SG" --protocol udp --port 7882 --source-group "$SFU_SG" >/dev/null
    echo "Adding TCP (5349) for TURN/TLS..."
    aws ec2 authorize-security-group-ingress --group-id "$SFU_SG" --protocol tcp --port 5349 --cidr 0.0.0.0/0 >/dev/null
    echo "SFU rules added"
fi

# ============================================================================
# INGRESS SECURITY GROUP
# ============================================================================
echo ""
echo "--- INGRESS SECURITY GROUP ---"
INGRESS_SG=$(find_sg "$INGRESS_SG_NAME")
if [ -n "$INGRESS_SG" ]; then
    echo "Ingress SG already exists: $INGRESS_SG"
else
    echo "Creating Ingress Security Group..."
    INGRESS_SG=$(aws ec2 create-security-group \
        --group-name "$INGRESS_SG_NAME" \
        --description "Ingress security group" \
        --vpc-id "$VPC_ID" \
        --query 'GroupId' \
        --output text)
    aws ec2 create-tags --resources "$INGRESS_SG" --tags "Key=Name,Value=${INGRESS_SG_NAME}" >/dev/null
    echo "Ingress SG created: $INGRESS_SG"

    echo "Adding TCP (1935) for RTMP..."
    aws ec2 authorize-security-group-ingress --group-id "$INGRESS_SG" --protocol tcp --port 1935 --cidr 0.0.0.0/0 >/dev/null
    echo "Adding TCP (8080) for WHIP from ALB..."
    aws ec2 authorize-security-group-ingress --group-id "$INGRESS_SG" --protocol tcp --port 8080 --source-group "$ALB_SG" >/dev/null
    echo "Adding TCP (8081) for health from ALB..."
    aws ec2 authorize-security-group-ingress --group-id "$INGRESS_SG" --protocol tcp --port 8081 --source-group "$ALB_SG" >/dev/null
    echo "Ingress rules added"
fi

# ============================================================================
# EGRESS SECURITY GROUP
# ============================================================================
echo ""
echo "--- EGRESS SECURITY GROUP ---"
EGRESS_SG=$(find_sg "$EGRESS_SG_NAME")
if [ -n "$EGRESS_SG" ]; then
    echo "Egress SG already exists: $EGRESS_SG"
else
    echo "Creating Egress Security Group..."
    EGRESS_SG=$(aws ec2 create-security-group \
        --group-name "$EGRESS_SG_NAME" \
        --description "Egress security group" \
        --vpc-id "$VPC_ID" \
        --query 'GroupId' \
        --output text)
    aws ec2 create-tags --resources "$EGRESS_SG" --tags "Key=Name,Value=${EGRESS_SG_NAME}" >/dev/null
    echo "Egress SG created: $EGRESS_SG"

    echo "Adding TCP (8081) for health from ALB..."
    aws ec2 authorize-security-group-ingress --group-id "$EGRESS_SG" --protocol tcp --port 8081 --source-group "$ALB_SG" >/dev/null
    echo "Egress rules added"
fi

# ============================================================================
# REDIS SECURITY GROUP
# ============================================================================
echo ""
echo "--- REDIS SECURITY GROUP ---"
REDIS_SG=$(find_sg "$REDIS_SG_NAME")
if [ -n "$REDIS_SG" ]; then
    echo "Redis SG already exists: $REDIS_SG"
else
    echo "Creating Redis Security Group..."
    REDIS_SG=$(aws ec2 create-security-group \
        --group-name "$REDIS_SG_NAME" \
        --description "Redis security group" \
        --vpc-id "$VPC_ID" \
        --query 'GroupId' \
        --output text)
    aws ec2 create-tags --resources "$REDIS_SG" --tags "Key=Name,Value=${REDIS_SG_NAME}" >/dev/null
    echo "Redis SG created: $REDIS_SG"

    echo "Adding TCP (6379) from SFU..."
    aws ec2 authorize-security-group-ingress --group-id "$REDIS_SG" --protocol tcp --port 6379 --source-group "$SFU_SG" >/dev/null
    echo "Adding TCP (6379) from Ingress..."
    aws ec2 authorize-security-group-ingress --group-id "$REDIS_SG" --protocol tcp --port 6379 --source-group "$INGRESS_SG" >/dev/null
    echo "Adding TCP (6379) from Egress..."
    aws ec2 authorize-security-group-ingress --group-id "$REDIS_SG" --protocol tcp --port 6379 --source-group "$EGRESS_SG" >/dev/null
    echo "Redis rules added"
fi

echo ""
echo "=========================================="
echo "Security Groups Ready!"
echo "=========================================="
echo "ALB:     $ALB_SG"
echo "SFU:     $SFU_SG"
echo "Ingress: $INGRESS_SG"
echo "Egress:  $EGRESS_SG"
echo "Redis:   $REDIS_SG"
