#!/bin/bash
# 00-setup-dns.sh - Setup Route 53 Hosted Zone (run this first)

set -e

SCRIPT_DIR="$(dirname "$0")"
cd "$SCRIPT_DIR"

echo "=========================================="
echo "Setup DNS - Route 53 Hosted Zone"
echo "=========================================="
echo ""

# Check AWS CLI
if ! aws sts get-caller-identity &> /dev/null; then
    echo "ERROR: AWS credentials not configured"
    echo "Run: aws configure"
    exit 1
fi

source ./config.sh

echo "Domain: $DOMAIN_NAME"
echo ""

# Create Route 53 Hosted Zone
echo "Creating Route 53 Hosted Zone..."
bash ./05-route53.sh

echo ""
echo "=========================================="
echo "DNS SETUP COMPLETE"
echo "=========================================="
echo ""
echo "NEXT STEPS:"
echo ""
echo "1. Go to your domain registrar (where you bought $DOMAIN_NAME)"
echo "2. Update the nameservers to the ones shown above"
echo "3. Wait for DNS propagation (5-60 minutes typically)"
echo ""
echo "4. Test DNS propagation with:"
echo "   dig NS $DOMAIN_NAME @8.8.8.8"
echo ""
echo "5. Once DNS is working, run:"
echo "   ./avirrav --deploy"
echo ""
echo "=========================================="
