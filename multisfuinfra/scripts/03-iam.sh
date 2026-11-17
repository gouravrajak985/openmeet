#!/bin/bash
# 03-iam.sh - Create IAM roles and policies

set -e
source "$(dirname "$0")/config.sh"

echo "=========================================="
echo "Creating IAM Roles"
echo "=========================================="

# Trust policy for EC2
echo "Creating EC2 trust policy..."
cat > /tmp/ec2-trust-policy.json << 'EOF'
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Service": "ec2.amazonaws.com"
      },
      "Action": "sts:AssumeRole"
    }
  ]
}
EOF
echo "Trust policy created"

# ============================================================================
# SFU IAM
# ============================================================================
echo ""
echo "--- SFU IAM ---"
if [ -n "$(find_iam_role "$SFU_ROLE_NAME")" ]; then
    echo "SFU Role already exists: $SFU_ROLE_NAME"
else
    echo "Creating SFU IAM Role..."
    aws iam create-role \
        --role-name "$SFU_ROLE_NAME" \
        --assume-role-policy-document file:///tmp/ec2-trust-policy.json \
        --tags "Key=Name,Value=${SFU_ROLE_NAME}" >/dev/null 2>&1
    echo "SFU Role created"

    echo "Attaching SSM policy..."
    aws iam attach-role-policy \
        --role-name "$SFU_ROLE_NAME" \
        --policy-arn "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore" 2>/dev/null || true
    echo "Attaching CloudWatch policy..."
    aws iam attach-role-policy \
        --role-name "$SFU_ROLE_NAME" \
        --policy-arn "arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy" 2>/dev/null || true
    echo "Policies attached"
fi

if [ -z "$(find_iam_profile "$SFU_PROFILE_NAME")" ]; then
    echo "Creating SFU Instance Profile..."
    aws iam create-instance-profile --instance-profile-name "$SFU_PROFILE_NAME" >/dev/null 2>&1 || true
    aws iam add-role-to-instance-profile \
        --instance-profile-name "$SFU_PROFILE_NAME" \
        --role-name "$SFU_ROLE_NAME" 2>/dev/null || true
    echo "SFU Instance Profile created"
else
    echo "SFU Instance Profile already exists"
fi

# ============================================================================
# INGRESS IAM
# ============================================================================
echo ""
echo "--- INGRESS IAM ---"
if [ -n "$(find_iam_role "$INGRESS_ROLE_NAME")" ]; then
    echo "Ingress Role already exists: $INGRESS_ROLE_NAME"
else
    echo "Creating Ingress IAM Role..."
    aws iam create-role \
        --role-name "$INGRESS_ROLE_NAME" \
        --assume-role-policy-document file:///tmp/ec2-trust-policy.json \
        --tags "Key=Name,Value=${INGRESS_ROLE_NAME}" >/dev/null 2>&1
    echo "Ingress Role created"

    echo "Attaching SSM policy..."
    aws iam attach-role-policy \
        --role-name "$INGRESS_ROLE_NAME" \
        --policy-arn "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore" 2>/dev/null || true
    echo "Attaching CloudWatch policy..."
    aws iam attach-role-policy \
        --role-name "$INGRESS_ROLE_NAME" \
        --policy-arn "arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy" 2>/dev/null || true
    echo "Policies attached"
fi

if [ -z "$(find_iam_profile "$INGRESS_PROFILE_NAME")" ]; then
    echo "Creating Ingress Instance Profile..."
    aws iam create-instance-profile --instance-profile-name "$INGRESS_PROFILE_NAME" >/dev/null 2>&1 || true
    aws iam add-role-to-instance-profile \
        --instance-profile-name "$INGRESS_PROFILE_NAME" \
        --role-name "$INGRESS_ROLE_NAME" 2>/dev/null || true
    echo "Ingress Instance Profile created"
else
    echo "Ingress Instance Profile already exists"
fi

# ============================================================================
# EGRESS IAM
# ============================================================================
echo ""
echo "--- EGRESS IAM ---"
if [ -n "$(find_iam_role "$EGRESS_ROLE_NAME")" ]; then
    echo "Egress Role already exists: $EGRESS_ROLE_NAME"
else
    echo "Creating Egress IAM Role..."
    aws iam create-role \
        --role-name "$EGRESS_ROLE_NAME" \
        --assume-role-policy-document file:///tmp/ec2-trust-policy.json \
        --tags "Key=Name,Value=${EGRESS_ROLE_NAME}" >/dev/null 2>&1
    echo "Egress Role created"

    echo "Attaching SSM policy..."
    aws iam attach-role-policy \
        --role-name "$EGRESS_ROLE_NAME" \
        --policy-arn "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore" 2>/dev/null || true
    echo "Attaching CloudWatch policy..."
    aws iam attach-role-policy \
        --role-name "$EGRESS_ROLE_NAME" \
        --policy-arn "arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy" 2>/dev/null || true
    echo "Policies attached"
fi

if [ -z "$(find_iam_profile "$EGRESS_PROFILE_NAME")" ]; then
    echo "Creating Egress Instance Profile..."
    aws iam create-instance-profile --instance-profile-name "$EGRESS_PROFILE_NAME" >/dev/null 2>&1 || true
    aws iam add-role-to-instance-profile \
        --instance-profile-name "$EGRESS_PROFILE_NAME" \
        --role-name "$EGRESS_ROLE_NAME" 2>/dev/null || true
    echo "Egress Instance Profile created"
else
    echo "Egress Instance Profile already exists"
fi

# Wait for instance profiles to be ready
echo ""
echo "Waiting for IAM propagation (10s)..."
sleep 10
echo "IAM propagation complete"

echo ""
echo "=========================================="
echo "IAM Roles Ready!"
echo "=========================================="
