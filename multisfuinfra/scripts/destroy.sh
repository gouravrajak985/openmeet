#!/bin/bash
# destroy.sh - Destroy Avirrav RTC Infrastructure

set -e

SCRIPT_DIR="$(dirname "$0")"
cd "$SCRIPT_DIR"

source ./config.sh
load_state

echo "============================================"
echo "    AVIRRAV RTC INFRASTRUCTURE DESTROY"
echo "============================================"
echo ""
echo "This will DELETE all resources!"
echo ""
read -p "Are you sure? Type 'yes' to confirm: " CONFIRM
if [ "$CONFIRM" != "yes" ]; then
    echo "Aborted."
    exit 0
fi

echo ""
echo "Deleting Auto Scaling Groups..."
aws autoscaling delete-auto-scaling-group --auto-scaling-group-name "${NAME_PREFIX}-sfu-asg" --force-delete 2>/dev/null || true
aws autoscaling delete-auto-scaling-group --auto-scaling-group-name "${NAME_PREFIX}-ingress-asg" --force-delete 2>/dev/null || true
aws autoscaling delete-auto-scaling-group --auto-scaling-group-name "${NAME_PREFIX}-egress-asg" --force-delete 2>/dev/null || true

echo "Waiting for instances to terminate..."
sleep 30

echo "Deleting Launch Templates..."
aws ec2 delete-launch-template --launch-template-name "${NAME_PREFIX}-sfu-lt" 2>/dev/null || true
aws ec2 delete-launch-template --launch-template-name "${NAME_PREFIX}-ingress-lt" 2>/dev/null || true
aws ec2 delete-launch-template --launch-template-name "${NAME_PREFIX}-egress-lt" 2>/dev/null || true

echo "Deleting Load Balancer..."
if [ -n "$ALB_ARN" ]; then
    aws elbv2 delete-load-balancer --load-balancer-arn "$ALB_ARN" 2>/dev/null || true
    sleep 30
fi

echo "Deleting Target Groups..."
if [ -n "$SFU_TG_ARN" ]; then
    aws elbv2 delete-target-group --target-group-arn "$SFU_TG_ARN" 2>/dev/null || true
fi
if [ -n "$INGRESS_TG_ARN" ]; then
    aws elbv2 delete-target-group --target-group-arn "$INGRESS_TG_ARN" 2>/dev/null || true
fi
if [ -n "$EGRESS_TG_ARN" ]; then
    aws elbv2 delete-target-group --target-group-arn "$EGRESS_TG_ARN" 2>/dev/null || true
fi

echo "Deleting ACM Certificate..."
if [ -n "$CERT_ARN" ]; then
    aws acm delete-certificate --certificate-arn "$CERT_ARN" 2>/dev/null || true
fi

echo "Deleting Redis EC2 Instance..."
if [ -n "$REDIS_INSTANCE_ID" ]; then
    aws ec2 terminate-instances --instance-ids "$REDIS_INSTANCE_ID" 2>/dev/null || true
    echo "Waiting for Redis instance to terminate..."
    aws ec2 wait instance-terminated --instance-ids "$REDIS_INSTANCE_ID" 2>/dev/null || true
fi

echo "Deleting IAM..."
aws iam remove-role-from-instance-profile --instance-profile-name "${NAME_PREFIX}-sfu-profile" --role-name "${NAME_PREFIX}-sfu-role" 2>/dev/null || true
aws iam remove-role-from-instance-profile --instance-profile-name "${NAME_PREFIX}-ingress-profile" --role-name "${NAME_PREFIX}-ingress-role" 2>/dev/null || true
aws iam remove-role-from-instance-profile --instance-profile-name "${NAME_PREFIX}-egress-profile" --role-name "${NAME_PREFIX}-egress-role" 2>/dev/null || true

aws iam delete-instance-profile --instance-profile-name "${NAME_PREFIX}-sfu-profile" 2>/dev/null || true
aws iam delete-instance-profile --instance-profile-name "${NAME_PREFIX}-ingress-profile" 2>/dev/null || true
aws iam delete-instance-profile --instance-profile-name "${NAME_PREFIX}-egress-profile" 2>/dev/null || true

for role in sfu ingress egress; do
    aws iam detach-role-policy --role-name "${NAME_PREFIX}-${role}-role" --policy-arn "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore" 2>/dev/null || true
    aws iam detach-role-policy --role-name "${NAME_PREFIX}-${role}-role" --policy-arn "arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy" 2>/dev/null || true
    aws iam delete-role --role-name "${NAME_PREFIX}-${role}-role" 2>/dev/null || true
done

echo "Deleting Security Groups..."
for sg in "$REDIS_SG" "$EGRESS_SG" "$INGRESS_SG" "$SFU_SG" "$ALB_SG"; do
    if [ -n "$sg" ]; then
        aws ec2 delete-security-group --group-id "$sg" 2>/dev/null || true
    fi
done

echo "Deleting NAT Gateway..."
if [ -n "$NAT_GW_ID" ]; then
    aws ec2 delete-nat-gateway --nat-gateway-id "$NAT_GW_ID" 2>/dev/null || true
    sleep 60
fi

if [ -n "$EIP_ALLOC" ]; then
    aws ec2 release-address --allocation-id "$EIP_ALLOC" 2>/dev/null || true
fi

echo "Deleting Subnets..."
for subnet in "$PRIVATE_SUBNET_1" "$PRIVATE_SUBNET_2" "$PUBLIC_SUBNET_1" "$PUBLIC_SUBNET_2"; do
    if [ -n "$subnet" ]; then
        aws ec2 delete-subnet --subnet-id "$subnet" 2>/dev/null || true
    fi
done

echo "Deleting Internet Gateway..."
if [ -n "$IGW_ID" ] && [ -n "$VPC_ID" ]; then
    aws ec2 detach-internet-gateway --internet-gateway-id "$IGW_ID" --vpc-id "$VPC_ID" 2>/dev/null || true
    aws ec2 delete-internet-gateway --internet-gateway-id "$IGW_ID" 2>/dev/null || true
fi

echo "Deleting Route Tables..."
for rt in "$PUBLIC_RT" "$PRIVATE_RT"; do
    if [ -n "$rt" ]; then
        aws ec2 delete-route-table --route-table-id "$rt" 2>/dev/null || true
    fi
done

echo "Deleting VPC..."
if [ -n "$VPC_ID" ]; then
    aws ec2 delete-vpc --vpc-id "$VPC_ID" 2>/dev/null || true
fi

echo "Deleting Route 53 Hosted Zone..."
if [ -n "$HOSTED_ZONE_ID" ]; then
    # Delete all non-NS/SOA records first
    echo "Deleting DNS records..."
    RECORDS=$(aws route53 list-resource-record-sets --hosted-zone-id "$HOSTED_ZONE_ID" \
        --query "ResourceRecordSets[?Type != 'NS' && Type != 'SOA']" --output json)

    RECORD_COUNT=$(echo "$RECORDS" | jq 'length')
    if [ "$RECORD_COUNT" -gt 0 ]; then
        # Build change batch to delete all records
        CHANGE_BATCH=$(echo "$RECORDS" | jq '{Changes: [.[] | {Action: "DELETE", ResourceRecordSet: .}]}')
        aws route53 change-resource-record-sets \
            --hosted-zone-id "$HOSTED_ZONE_ID" \
            --change-batch "$CHANGE_BATCH" 2>/dev/null || true
        echo "Deleted $RECORD_COUNT DNS records"
        sleep 5
    fi

    # Now delete the hosted zone
    echo "Deleting hosted zone..."
    aws route53 delete-hosted-zone --id "$HOSTED_ZONE_ID" 2>/dev/null || true
    echo "Route 53 hosted zone deleted"
fi

rm -f "$STATE_FILE"

echo ""
echo "============================================"
echo "    DESTRUCTION COMPLETE"
echo "============================================"
