#!/bin/bash
# 06-acm.sh - Create ACM Certificate

set -e
source "$(dirname "$0")/config.sh"

echo "=========================================="
echo "Creating SSL Certificate"
echo "=========================================="

# ============================================================================
# CHECK IF EXISTS
# ============================================================================
echo ""
echo "--- CHECKING EXISTING ---"
EXISTING_CERT=$(find_cert "$DOMAIN_NAME")
if [ -n "$EXISTING_CERT" ]; then
    # Check if it's issued
    CERT_STATUS=$(aws acm describe-certificate \
        --certificate-arn "$EXISTING_CERT" \
        --query 'Certificate.Status' \
        --output text 2>/dev/null)
    if [ "$CERT_STATUS" = "ISSUED" ]; then
        echo "Certificate already exists and is ISSUED: $EXISTING_CERT"
        exit 0
    fi
    echo "Certificate exists but status is: $CERT_STATUS"
    CERT_ARN="$EXISTING_CERT"
else
    # Find hosted zone
    HOSTED_ZONE_ID=$(find_hosted_zone "$DOMAIN_NAME")
    if [ -z "$HOSTED_ZONE_ID" ]; then
        echo "ERROR: Route 53 hosted zone not found for $DOMAIN_NAME"
        echo "Run DNS setup first."
        exit 1
    fi
    echo "Using Hosted Zone: $HOSTED_ZONE_ID"

    # ============================================================================
    # REQUEST CERTIFICATE
    # ============================================================================
    echo ""
    echo "--- REQUEST CERTIFICATE ---"
    echo "Requesting certificate for $DOMAIN_NAME..."
    CERT_ARN=$(aws acm request-certificate \
        --domain-name "$DOMAIN_NAME" \
        --subject-alternative-names "*.$DOMAIN_NAME" \
        --validation-method DNS \
        --query 'CertificateArn' \
        --output text)
    echo "Certificate requested: $CERT_ARN"

    echo "Waiting for certificate details..."
    sleep 5
    echo "Certificate details ready"
fi

# ============================================================================
# DNS VALIDATION
# ============================================================================
echo ""
echo "--- DNS VALIDATION ---"

# Find hosted zone if not already set
if [ -z "$HOSTED_ZONE_ID" ]; then
    HOSTED_ZONE_ID=$(find_hosted_zone "$DOMAIN_NAME")
fi

echo "Getting validation records..."
VALIDATION_RECORDS=$(aws acm describe-certificate \
    --certificate-arn "$CERT_ARN" \
    --query 'Certificate.DomainValidationOptions[0].ResourceRecord')

VALIDATION_NAME=$(echo "$VALIDATION_RECORDS" | jq -r '.Name')
VALIDATION_VALUE=$(echo "$VALIDATION_RECORDS" | jq -r '.Value')

if [ "$VALIDATION_NAME" != "null" ] && [ -n "$VALIDATION_NAME" ]; then
    echo "Validation Name: $VALIDATION_NAME"
    echo "Validation Value: $VALIDATION_VALUE"

    echo "Creating DNS validation record..."
    cat > /tmp/dns-validation.json << EOF
{
  "Changes": [
    {
      "Action": "UPSERT",
      "ResourceRecordSet": {
        "Name": "$VALIDATION_NAME",
        "Type": "CNAME",
        "TTL": 300,
        "ResourceRecords": [
          {
            "Value": "$VALIDATION_VALUE"
          }
        ]
      }
    }
  ]
}
EOF

    aws route53 change-resource-record-sets \
        --hosted-zone-id "$HOSTED_ZONE_ID" \
        --change-batch file:///tmp/dns-validation.json >/dev/null
    echo "Validation record created"
else
    echo "Validation record may already exist"
fi

# ============================================================================
# WAIT FOR VALIDATION
# ============================================================================
echo ""
echo "--- VALIDATION ---"
echo "Waiting for certificate validation..."
echo "(This may take several minutes)"
aws acm wait certificate-validated --certificate-arn "$CERT_ARN"
echo "Certificate validated!"

echo ""
echo "=========================================="
echo "SSL Certificate Ready!"
echo "=========================================="
echo "ARN: $CERT_ARN"
echo "Domains: $DOMAIN_NAME, *.$DOMAIN_NAME"
