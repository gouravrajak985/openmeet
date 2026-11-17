#!/bin/bash
# deploy.sh - Deploy Avirrav RTC Infrastructure

set -e

SCRIPT_DIR="$(dirname "$0")"
cd "$SCRIPT_DIR"

echo "============================================"
echo "    AVIRRAV RTC INFRASTRUCTURE DEPLOY"
echo "============================================"
echo ""

# Check AWS CLI
if ! command -v aws &> /dev/null; then
    echo "ERROR: AWS CLI not installed"
    exit 1
fi

# Check AWS credentials
if ! aws sts get-caller-identity &> /dev/null; then
    echo "ERROR: AWS credentials not configured"
    echo "Run: aws login"
    exit 1
fi

echo "AWS Account: $(aws sts get-caller-identity --query 'Account' --output text)"
echo ""

# Source config
source ./config.sh

# Check if Route 53 hosted zone exists
echo "Checking DNS setup for $DOMAIN_NAME..."
EXISTING_ZONE=$(aws route53 list-hosted-zones-by-name \
    --dns-name "$DOMAIN_NAME" \
    --query "HostedZones[?Name=='${DOMAIN_NAME}.'].Id" \
    --output text 2>/dev/null | head -1)

if [ -z "$EXISTING_ZONE" ]; then
    echo ""
    echo "Route 53 hosted zone not found."
    echo "Creating hosted zone first..."

    # Create hosted zone
    HOSTED_ZONE_ID=$(aws route53 create-hosted-zone \
        --name "$DOMAIN_NAME" \
        --caller-reference "$(date +%s)" \
        --query 'HostedZone.Id' \
        --output text | sed 's|/hostedzone/||')

    echo ""
    echo "============================================"
    echo "    HOSTED ZONE CREATED"
    echo "============================================"
    echo ""
    echo "Update your domain registrar with these nameservers:"
    echo ""
    aws route53 get-hosted-zone --id "$HOSTED_ZONE_ID" \
        --query 'DelegationSet.NameServers' --output text | tr '\t' '\n'
    echo ""
    echo "Then run this script again after DNS propagates."
    echo ""
    echo "Check propagation with: dig NS $DOMAIN_NAME"
    echo "============================================"
    exit 0
fi

# Check if DNS is propagated (use Google DNS to avoid local cache)
echo "Checking DNS propagation..."
NS_CHECK=$(dig NS "$DOMAIN_NAME" @8.8.8.8 +short 2>/dev/null | grep -c "awsdns" || true)

if [ "$NS_CHECK" -eq 0 ]; then
    echo ""
    echo "============================================"
    echo "    DNS NOT READY"
    echo "============================================"
    echo ""
    echo "Nameservers are not pointing to AWS yet."
    echo ""
    echo "Current nameservers (via Google DNS):"
    dig NS "$DOMAIN_NAME" @8.8.8.8 +short
    echo ""
    echo "Expected: AWS nameservers containing 'awsdns'"
    echo ""
    echo "Please update nameservers at your domain registrar"
    echo "and wait for DNS propagation (can take 1-48 hours)."
    echo ""
    echo "Check again with: dig NS $DOMAIN_NAME"
    echo "Then run this script again."
    echo "============================================"
    exit 0
fi

echo "DNS is ready! Nameservers pointing to AWS."
echo ""

# Check for existing state file
if [ -f "$STATE_FILE" ]; then
    echo "Found existing state file. Resuming deployment..."
    load_state
else
    # Clear state file
    rm -f "$STATE_FILE"
    touch "$STATE_FILE"

    # Save API credentials
    echo "=========================================="
    echo "API Credentials (SAVE THESE!)"
    echo "=========================================="
    echo "API Key: $API_KEY"
    echo "API Secret: $API_SECRET"
    echo ""
    save_state "API_KEY" "$API_KEY"
    save_state "API_SECRET" "$API_SECRET"
fi

read -p "Press Enter to continue with deployment..."

# Run scripts in order
if [ -z "$VPC_ID" ]; then
    echo ""
    echo "Step 1/7: Creating VPC..."
    bash ./01-vpc.sh
    load_state
else
    echo "Step 1/7: VPC exists, skipping..."
fi

if [ -z "$ALB_SG" ]; then
    echo ""
    echo "Step 2/7: Creating Security Groups..."
    bash ./02-security-groups.sh
    load_state
else
    echo "Step 2/7: Security Groups exist, skipping..."
fi

if ! aws iam get-instance-profile --instance-profile-name "${NAME_PREFIX}-sfu-profile" &>/dev/null; then
    echo ""
    echo "Step 3/7: Creating IAM Roles..."
    bash ./03-iam.sh
else
    echo "Step 3/7: IAM Roles exist, skipping..."
fi

if [ -z "$REDIS_ENDPOINT" ]; then
    echo ""
    echo "Step 4/7: Creating Redis EC2..."
    bash ./04-redis.sh
    load_state
else
    echo "Step 4/7: Redis exists, skipping..."
fi

if [ -z "$CERT_ARN" ]; then
    echo ""
    echo "Step 5/7: Creating ACM Certificate..."
    bash ./06-acm.sh
    load_state
else
    echo "Step 5/7: Certificate exists, skipping..."
fi

if [ -z "$ALB_ARN" ]; then
    echo ""
    echo "Step 6/7: Creating ALB..."
    bash ./07-alb.sh
    load_state
else
    echo "Step 6/7: ALB exists, skipping..."
fi

echo ""
echo "Step 7/7: Creating Auto Scaling Groups..."
bash ./08-asg.sh

echo ""
echo "============================================"
echo "    DEPLOYMENT COMPLETE!"
echo "============================================"
echo ""
echo "Endpoints:"
echo "  SFU WebSocket:  wss://$SFU_DOMAIN"
echo "  WHIP Ingress:   https://$WHIP_DOMAIN/whip"
echo "  TURN Server:    $TURN_DOMAIN:3478"
echo "  RTMP:           rtmp://<ingress-ip>:1935/live/<stream-key>"
echo ""
echo "API Credentials:"
echo "  API Key:        $API_KEY"
echo "  API Secret:     $API_SECRET"
echo ""
echo "State file:      $STATE_FILE"
echo ""
echo "To redeploy services only: ./redeploy-services.sh"
echo "============================================"
