#!/bin/bash
# deploy-phase2.sh - Phase 2: Deploy infrastructure (run after DNS propagates)

set -e

SCRIPT_DIR="$(dirname "$0")"
cd "$SCRIPT_DIR"

echo "============================================"
echo "    PHASE 2: Infrastructure Deployment"
echo "============================================"
echo ""

# Check AWS CLI
if ! aws sts get-caller-identity &> /dev/null; then
    echo "ERROR: AWS credentials not configured"
    echo "Run: aws login"
    exit 1
fi

source ./config.sh
load_state

# Check if phase 1 was run
if [ -z "$API_KEY" ]; then
    echo "ERROR: Run deploy-phase1.sh first!"
    exit 1
fi

# Check DNS propagation (use Google DNS to avoid local cache)
echo "Checking DNS propagation for $DOMAIN_NAME..."
NS_CHECK=$(dig NS "$DOMAIN_NAME" @8.8.8.8 +short 2>/dev/null | grep -c "awsdns" || true)

if [ "$NS_CHECK" -eq 0 ]; then
    echo ""
    echo "WARNING: DNS doesn't seem to be propagated yet!"
    echo "The nameservers should contain 'awsdns'"
    echo ""
    echo "Current nameservers (via Google DNS):"
    dig NS "$DOMAIN_NAME" @8.8.8.8 +short
    echo ""
    read -p "Continue anyway? (y/n) " -n 1 -r
    echo ""
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo "Aborted. Wait for DNS propagation and try again."
        exit 0
    fi
else
    echo "DNS is propagated! Nameservers pointing to AWS."
fi

echo ""
echo "Step 1/7: Creating VPC..."
bash ./01-vpc.sh

echo ""
echo "Step 2/7: Creating Security Groups..."
bash ./02-security-groups.sh

echo ""
echo "Step 3/7: Creating IAM Roles..."
bash ./03-iam.sh

echo ""
echo "Step 4/7: Creating Redis EC2..."
bash ./04-redis.sh

echo ""
echo "Step 5/7: Creating ACM Certificate..."
bash ./06-acm.sh

echo ""
echo "Step 6/7: Creating ALB..."
bash ./07-alb.sh

echo ""
echo "Step 7/7: Creating Auto Scaling Groups..."
bash ./08-asg.sh

echo ""
echo "============================================"
echo "    DEPLOYMENT COMPLETE!"
echo "============================================"
echo ""
echo "SFU URL:        wss://$DOMAIN_NAME"
echo "Ingress URL:    https://ingress.$DOMAIN_NAME/whip"
echo "RTMP URL:       rtmp://<ingress-ip>:1935/live/<stream-key>"
echo ""
echo "API Key:        $API_KEY"
echo "API Secret:     $API_SECRET"
echo ""
echo "State file:     $STATE_FILE"
echo "============================================"
