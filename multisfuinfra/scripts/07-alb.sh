#!/bin/bash
# 07-alb.sh - Create Application Load Balancer

set -e
source "$(dirname "$0")/config.sh"

echo "=========================================="
echo "Creating Load Balancer"
echo "=========================================="

# Find dependencies
VPC_ID=$(find_vpc "$VPC_NAME")
PUBLIC_SUBNET_1=$(find_subnet "$PUBLIC_SUBNET_1_NAME")
PUBLIC_SUBNET_2=$(find_subnet "$PUBLIC_SUBNET_2_NAME")
ALB_SG=$(find_sg "$ALB_SG_NAME")
CERT_ARN=$(find_cert "$DOMAIN_NAME")
HOSTED_ZONE_ID=$(find_hosted_zone "$DOMAIN_NAME")

if [ -z "$VPC_ID" ]; then
    echo "ERROR: VPC not found. Run 01-vpc.sh first."
    exit 1
fi
if [ -z "$PUBLIC_SUBNET_1" ] || [ -z "$PUBLIC_SUBNET_2" ]; then
    echo "ERROR: Public subnets not found. Run 01-vpc.sh first."
    exit 1
fi
if [ -z "$ALB_SG" ]; then
    echo "ERROR: ALB security group not found. Run 02-security-groups.sh first."
    exit 1
fi
if [ -z "$CERT_ARN" ]; then
    echo "ERROR: Certificate not found. Run 06-acm.sh first."
    exit 1
fi

echo "Using VPC: $VPC_ID"
echo "Using Subnets: $PUBLIC_SUBNET_1, $PUBLIC_SUBNET_2"
echo "Using Certificate: $CERT_ARN"

# ============================================================================
# ALB
# ============================================================================
echo ""
echo "--- APPLICATION LOAD BALANCER ---"
ALB_ARN=$(find_alb "$ALB_NAME")
if [ -n "$ALB_ARN" ]; then
    echo "ALB already exists: $ALB_NAME"
else
    echo "Creating ALB..."
    ALB_ARN=$(aws elbv2 create-load-balancer \
        --name "$ALB_NAME" \
        --subnets "$PUBLIC_SUBNET_1" "$PUBLIC_SUBNET_2" \
        --security-groups "$ALB_SG" \
        --scheme internet-facing \
        --type application \
        --query 'LoadBalancers[0].LoadBalancerArn' \
        --output text)
    echo "ALB created: $ALB_NAME"
fi

ALB_DNS=$(aws elbv2 describe-load-balancers \
    --load-balancer-arns "$ALB_ARN" \
    --query 'LoadBalancers[0].DNSName' \
    --output text)
ALB_ZONE_ID=$(aws elbv2 describe-load-balancers \
    --load-balancer-arns "$ALB_ARN" \
    --query 'LoadBalancers[0].CanonicalHostedZoneId' \
    --output text)
echo "ALB DNS: $ALB_DNS"

# ============================================================================
# TARGET GROUPS
# ============================================================================
echo ""
echo "--- TARGET GROUPS ---"

# SFU Target Group
SFU_TG_ARN=$(find_tg "$SFU_TG_NAME")
if [ -n "$SFU_TG_ARN" ]; then
    echo "SFU Target Group already exists"
else
    echo "Creating SFU Target Group (port 7880)..."
    SFU_TG_ARN=$(aws elbv2 create-target-group \
        --name "$SFU_TG_NAME" \
        --protocol HTTP \
        --port 7880 \
        --vpc-id "$VPC_ID" \
        --health-check-path "/" \
        --health-check-interval-seconds 10 \
        --unhealthy-threshold-count 2 \
        --target-type instance \
        --query 'TargetGroups[0].TargetGroupArn' \
        --output text)
    echo "SFU Target Group created"

    echo "Enabling stickiness for WebSocket..."
    aws elbv2 modify-target-group-attributes \
        --target-group-arn "$SFU_TG_ARN" \
        --attributes Key=stickiness.enabled,Value=true Key=stickiness.type,Value=lb_cookie Key=stickiness.lb_cookie.duration_seconds,Value=86400 >/dev/null
    echo "Stickiness enabled"
fi

# Ingress Target Group
INGRESS_TG_ARN=$(find_tg "$INGRESS_TG_NAME")
if [ -n "$INGRESS_TG_ARN" ]; then
    echo "Ingress Target Group already exists"
else
    echo "Creating Ingress Target Group (port 8080)..."
    INGRESS_TG_ARN=$(aws elbv2 create-target-group \
        --name "$INGRESS_TG_NAME" \
        --protocol HTTP \
        --port 8080 \
        --vpc-id "$VPC_ID" \
        --health-check-path "/health" \
        --health-check-port 8081 \
        --target-type instance \
        --query 'TargetGroups[0].TargetGroupArn' \
        --output text)
    echo "Ingress Target Group created"
fi

# Egress Target Group
EGRESS_TG_ARN=$(find_tg "$EGRESS_TG_NAME")
if [ -n "$EGRESS_TG_ARN" ]; then
    echo "Egress Target Group already exists"
else
    echo "Creating Egress Target Group (port 8081)..."
    EGRESS_TG_ARN=$(aws elbv2 create-target-group \
        --name "$EGRESS_TG_NAME" \
        --protocol HTTP \
        --port 8081 \
        --vpc-id "$VPC_ID" \
        --health-check-path "/health" \
        --target-type instance \
        --query 'TargetGroups[0].TargetGroupArn' \
        --output text)
    echo "Egress Target Group created"
fi

# ============================================================================
# LISTENERS
# ============================================================================
echo ""
echo "--- LISTENERS ---"

# Check if HTTPS listener exists
HTTPS_LISTENER=$(aws elbv2 describe-listeners \
    --load-balancer-arn "$ALB_ARN" \
    --query "Listeners[?Port==\`443\`].ListenerArn" \
    --output text 2>/dev/null)

if [ -n "$HTTPS_LISTENER" ] && [ "$HTTPS_LISTENER" != "None" ]; then
    echo "HTTPS Listener already exists"
else
    echo "Creating HTTPS Listener (port 443)..."
    HTTPS_LISTENER=$(aws elbv2 create-listener \
        --load-balancer-arn "$ALB_ARN" \
        --protocol HTTPS \
        --port 443 \
        --ssl-policy ELBSecurityPolicy-TLS13-1-2-2021-06 \
        --certificates CertificateArn="$CERT_ARN" \
        --default-actions Type=forward,TargetGroupArn="$SFU_TG_ARN" \
        --query 'Listeners[0].ListenerArn' \
        --output text)
    echo "HTTPS Listener created (default -> SFU)"
fi

# Check if HTTP listener exists
HTTP_LISTENER=$(aws elbv2 describe-listeners \
    --load-balancer-arn "$ALB_ARN" \
    --query "Listeners[?Port==\`80\`].ListenerArn" \
    --output text 2>/dev/null)

if [ -n "$HTTP_LISTENER" ] && [ "$HTTP_LISTENER" != "None" ]; then
    echo "HTTP Listener already exists"
else
    echo "Creating HTTP Listener (port 80 -> redirect to HTTPS)..."
    aws elbv2 create-listener \
        --load-balancer-arn "$ALB_ARN" \
        --protocol HTTP \
        --port 80 \
        --default-actions Type=redirect,RedirectConfig='{Protocol=HTTPS,Port=443,StatusCode=HTTP_301}' >/dev/null
    echo "HTTP Listener created (redirect to HTTPS)"
fi

# ============================================================================
# LISTENER RULES
# ============================================================================
echo ""
echo "--- LISTENER RULES ---"

# Get existing rules
EXISTING_RULES=$(aws elbv2 describe-rules \
    --listener-arn "$HTTPS_LISTENER" \
    --query 'Rules[*].Priority' \
    --output text 2>/dev/null)

if echo "$EXISTING_RULES" | grep -q "100"; then
    echo "WHIP rule already exists"
else
    echo "Creating rule: $WHIP_DOMAIN -> Ingress..."
    aws elbv2 create-rule \
        --listener-arn "$HTTPS_LISTENER" \
        --priority 100 \
        --conditions Field=host-header,Values="$WHIP_DOMAIN" \
        --actions Type=forward,TargetGroupArn="$INGRESS_TG_ARN" >/dev/null
    echo "WHIP rule created"
fi

if echo "$EXISTING_RULES" | grep -q "110"; then
    echo "Egress rule already exists"
else
    echo "Creating rule: $EGRESS_DOMAIN -> Egress..."
    aws elbv2 create-rule \
        --listener-arn "$HTTPS_LISTENER" \
        --priority 110 \
        --conditions Field=host-header,Values="$EGRESS_DOMAIN" \
        --actions Type=forward,TargetGroupArn="$EGRESS_TG_ARN" >/dev/null
    echo "Egress rule created"
fi

echo "Default rule: $SFU_DOMAIN -> SFU (already set)"

# ============================================================================
# DNS RECORDS
# ============================================================================
echo ""
echo "--- DNS RECORDS ---"
echo "Creating DNS records..."

cat > /tmp/dns-records.json << EOF
{
  "Changes": [
    {
      "Action": "UPSERT",
      "ResourceRecordSet": {
        "Name": "$DOMAIN_NAME",
        "Type": "A",
        "AliasTarget": {
          "HostedZoneId": "$ALB_ZONE_ID",
          "DNSName": "$ALB_DNS",
          "EvaluateTargetHealth": true
        }
      }
    },
    {
      "Action": "UPSERT",
      "ResourceRecordSet": {
        "Name": "$SFU_DOMAIN",
        "Type": "A",
        "AliasTarget": {
          "HostedZoneId": "$ALB_ZONE_ID",
          "DNSName": "$ALB_DNS",
          "EvaluateTargetHealth": true
        }
      }
    },
    {
      "Action": "UPSERT",
      "ResourceRecordSet": {
        "Name": "$WHIP_DOMAIN",
        "Type": "A",
        "AliasTarget": {
          "HostedZoneId": "$ALB_ZONE_ID",
          "DNSName": "$ALB_DNS",
          "EvaluateTargetHealth": true
        }
      }
    },
    {
      "Action": "UPSERT",
      "ResourceRecordSet": {
        "Name": "$TURN_DOMAIN",
        "Type": "A",
        "AliasTarget": {
          "HostedZoneId": "$ALB_ZONE_ID",
          "DNSName": "$ALB_DNS",
          "EvaluateTargetHealth": true
        }
      }
    },
    {
      "Action": "UPSERT",
      "ResourceRecordSet": {
        "Name": "$EGRESS_DOMAIN",
        "Type": "A",
        "AliasTarget": {
          "HostedZoneId": "$ALB_ZONE_ID",
          "DNSName": "$ALB_DNS",
          "EvaluateTargetHealth": true
        }
      }
    }
  ]
}
EOF

aws route53 change-resource-record-sets \
    --hosted-zone-id "$HOSTED_ZONE_ID" \
    --change-batch file:///tmp/dns-records.json >/dev/null
echo "DNS records created"

echo ""
echo "=========================================="
echo "Load Balancer Ready!"
echo "=========================================="
echo "ALB: $ALB_DNS"
echo ""
echo "Subdomains configured:"
echo "  SFU:    https://$SFU_DOMAIN"
echo "  WHIP:   https://$WHIP_DOMAIN"
echo "  TURN:   $TURN_DOMAIN"
echo "  Egress: https://$EGRESS_DOMAIN"
