#!/bin/bash
# 01-vpc.sh - Create VPC, subnets, gateways

set -e
source "$(dirname "$0")/config.sh"

echo "=========================================="
echo "Creating VPC Infrastructure"
echo "=========================================="

# ============================================================================
# CHECK IF EXISTS
# ============================================================================
echo ""
echo "--- CHECKING EXISTING ---"
EXISTING_VPC=$(find_vpc "$VPC_NAME")
if [ -n "$EXISTING_VPC" ]; then
    echo "VPC already exists: $EXISTING_VPC"
    echo "Skipping VPC creation"
    exit 0
fi

# Get AZs
echo "Fetching availability zones..."
AZS=($(get_azs))
AZ1="${AZS[0]}"
AZ2="${AZS[1]}"
echo "Using AZs: $AZ1, $AZ2"

# ============================================================================
# VPC
# ============================================================================
echo ""
echo "--- VPC ---"
echo "Creating VPC ($VPC_CIDR)..."
VPC_ID=$(aws ec2 create-vpc \
    --cidr-block "$VPC_CIDR" \
    --tag-specifications "ResourceType=vpc,Tags=[{Key=Name,Value=${VPC_NAME}}]" \
    --query 'Vpc.VpcId' \
    --output text)
echo "VPC created: $VPC_ID"

echo "Enabling DNS hostnames..."
aws ec2 modify-vpc-attribute --vpc-id "$VPC_ID" --enable-dns-hostnames >/dev/null
echo "DNS hostnames enabled"

# ============================================================================
# INTERNET GATEWAY
# ============================================================================
echo ""
echo "--- INTERNET GATEWAY ---"
echo "Creating Internet Gateway..."
IGW_ID=$(aws ec2 create-internet-gateway \
    --tag-specifications "ResourceType=internet-gateway,Tags=[{Key=Name,Value=${IGW_NAME}}]" \
    --query 'InternetGateway.InternetGatewayId' \
    --output text)
echo "IGW created: $IGW_ID"

echo "Attaching IGW to VPC..."
aws ec2 attach-internet-gateway --vpc-id "$VPC_ID" --internet-gateway-id "$IGW_ID" >/dev/null
echo "IGW attached"

# ============================================================================
# PUBLIC SUBNETS
# ============================================================================
echo ""
echo "--- PUBLIC SUBNETS ---"
echo "Creating Public Subnet 1 ($PUBLIC_SUBNET_1_CIDR in $AZ1)..."
PUBLIC_SUBNET_1=$(aws ec2 create-subnet \
    --vpc-id "$VPC_ID" \
    --cidr-block "$PUBLIC_SUBNET_1_CIDR" \
    --availability-zone "$AZ1" \
    --tag-specifications "ResourceType=subnet,Tags=[{Key=Name,Value=${PUBLIC_SUBNET_1_NAME}}]" \
    --query 'Subnet.SubnetId' \
    --output text)
aws ec2 modify-subnet-attribute --subnet-id "$PUBLIC_SUBNET_1" --map-public-ip-on-launch >/dev/null
echo "Public Subnet 1 created: $PUBLIC_SUBNET_1"

echo "Creating Public Subnet 2 ($PUBLIC_SUBNET_2_CIDR in $AZ2)..."
PUBLIC_SUBNET_2=$(aws ec2 create-subnet \
    --vpc-id "$VPC_ID" \
    --cidr-block "$PUBLIC_SUBNET_2_CIDR" \
    --availability-zone "$AZ2" \
    --tag-specifications "ResourceType=subnet,Tags=[{Key=Name,Value=${PUBLIC_SUBNET_2_NAME}}]" \
    --query 'Subnet.SubnetId' \
    --output text)
aws ec2 modify-subnet-attribute --subnet-id "$PUBLIC_SUBNET_2" --map-public-ip-on-launch >/dev/null
echo "Public Subnet 2 created: $PUBLIC_SUBNET_2"

# ============================================================================
# PRIVATE SUBNETS
# ============================================================================
echo ""
echo "--- PRIVATE SUBNETS ---"
echo "Creating Private Subnet 1 ($PRIVATE_SUBNET_1_CIDR in $AZ1)..."
PRIVATE_SUBNET_1=$(aws ec2 create-subnet \
    --vpc-id "$VPC_ID" \
    --cidr-block "$PRIVATE_SUBNET_1_CIDR" \
    --availability-zone "$AZ1" \
    --tag-specifications "ResourceType=subnet,Tags=[{Key=Name,Value=${PRIVATE_SUBNET_1_NAME}}]" \
    --query 'Subnet.SubnetId' \
    --output text)
echo "Private Subnet 1 created: $PRIVATE_SUBNET_1"

echo "Creating Private Subnet 2 ($PRIVATE_SUBNET_2_CIDR in $AZ2)..."
PRIVATE_SUBNET_2=$(aws ec2 create-subnet \
    --vpc-id "$VPC_ID" \
    --cidr-block "$PRIVATE_SUBNET_2_CIDR" \
    --availability-zone "$AZ2" \
    --tag-specifications "ResourceType=subnet,Tags=[{Key=Name,Value=${PRIVATE_SUBNET_2_NAME}}]" \
    --query 'Subnet.SubnetId' \
    --output text)
echo "Private Subnet 2 created: $PRIVATE_SUBNET_2"

# ============================================================================
# NAT GATEWAY
# ============================================================================
echo ""
echo "--- NAT GATEWAY ---"
echo "Allocating Elastic IP..."
EIP_ALLOC=$(aws ec2 allocate-address \
    --domain vpc \
    --tag-specifications "ResourceType=elastic-ip,Tags=[{Key=Name,Value=${NAT_EIP_NAME}}]" \
    --query 'AllocationId' \
    --output text)
echo "Elastic IP allocated: $EIP_ALLOC"

echo "Creating NAT Gateway..."
NAT_GW_ID=$(aws ec2 create-nat-gateway \
    --subnet-id "$PUBLIC_SUBNET_1" \
    --allocation-id "$EIP_ALLOC" \
    --tag-specifications "ResourceType=natgateway,Tags=[{Key=Name,Value=${NAT_NAME}}]" \
    --query 'NatGateway.NatGatewayId' \
    --output text)
echo "NAT Gateway created: $NAT_GW_ID"

echo "Waiting for NAT Gateway to become available..."
aws ec2 wait nat-gateway-available --nat-gateway-ids "$NAT_GW_ID"
echo "NAT Gateway is available"

# ============================================================================
# ROUTE TABLES
# ============================================================================
echo ""
echo "--- ROUTE TABLES ---"
echo "Creating Public Route Table..."
PUBLIC_RT=$(aws ec2 create-route-table \
    --vpc-id "$VPC_ID" \
    --tag-specifications "ResourceType=route-table,Tags=[{Key=Name,Value=${PUBLIC_RT_NAME}}]" \
    --query 'RouteTable.RouteTableId' \
    --output text)
echo "Public Route Table created: $PUBLIC_RT"

echo "Adding route to Internet Gateway..."
aws ec2 create-route --route-table-id "$PUBLIC_RT" --destination-cidr-block "0.0.0.0/0" --gateway-id "$IGW_ID" >/dev/null
echo "Route added: 0.0.0.0/0 -> IGW"

echo "Associating public subnets..."
aws ec2 associate-route-table --route-table-id "$PUBLIC_RT" --subnet-id "$PUBLIC_SUBNET_1" >/dev/null
aws ec2 associate-route-table --route-table-id "$PUBLIC_RT" --subnet-id "$PUBLIC_SUBNET_2" >/dev/null
echo "Public subnets associated"

echo "Creating Private Route Table..."
PRIVATE_RT=$(aws ec2 create-route-table \
    --vpc-id "$VPC_ID" \
    --tag-specifications "ResourceType=route-table,Tags=[{Key=Name,Value=${PRIVATE_RT_NAME}}]" \
    --query 'RouteTable.RouteTableId' \
    --output text)
echo "Private Route Table created: $PRIVATE_RT"

echo "Adding route to NAT Gateway..."
aws ec2 create-route --route-table-id "$PRIVATE_RT" --destination-cidr-block "0.0.0.0/0" --nat-gateway-id "$NAT_GW_ID" >/dev/null
echo "Route added: 0.0.0.0/0 -> NAT"

echo "Associating private subnets..."
aws ec2 associate-route-table --route-table-id "$PRIVATE_RT" --subnet-id "$PRIVATE_SUBNET_1" >/dev/null
aws ec2 associate-route-table --route-table-id "$PRIVATE_RT" --subnet-id "$PRIVATE_SUBNET_2" >/dev/null
echo "Private subnets associated"

echo ""
echo "=========================================="
echo "VPC Infrastructure Created!"
echo "=========================================="
