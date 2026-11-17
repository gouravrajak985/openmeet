#!/bin/bash
# 05-route53.sh - Create Route 53 Hosted Zone

set -e
source "$(dirname "$0")/config.sh"
load_state

echo "=========================================="
echo "Creating Route 53 Hosted Zone..."
echo "=========================================="

# Create hosted zone
HOSTED_ZONE_ID=$(aws route53 create-hosted-zone \
    --name "$DOMAIN_NAME" \
    --caller-reference "$(date +%s)" \
    --query 'HostedZone.Id' \
    --output text 2>/dev/null | sed 's|/hostedzone/||') || \
HOSTED_ZONE_ID=$(aws route53 list-hosted-zones-by-name \
    --dns-name "$DOMAIN_NAME" \
    --query 'HostedZones[0].Id' \
    --output text | sed 's|/hostedzone/||')

echo "Hosted Zone ID: $HOSTED_ZONE_ID"
save_state "HOSTED_ZONE_ID" "$HOSTED_ZONE_ID"

# Get nameservers
echo ""
echo "=========================================="
echo "IMPORTANT: Update your domain registrar!"
echo "=========================================="
echo ""
echo "Add these nameservers to $DOMAIN_NAME:"
echo ""
aws route53 get-hosted-zone \
    --id "$HOSTED_ZONE_ID" \
    --query 'DelegationSet.NameServers' \
    --output text | tr '\t' '\n'
echo ""
echo "=========================================="
