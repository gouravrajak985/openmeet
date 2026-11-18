#!/bin/bash
# finder.sh - Functions to find AWS resources by name/tag

# Find instances by Name tag (returns all matching, not just first)
find_instances() {
    local name="$1"
    aws ec2 describe-instances \
        --region "$AWS_REGION" \
        --filters \
            "Name=tag:Name,Values=$name" \
            "Name=instance-state-name,Values=pending,running,stopping,stopped" \
        --query "Reservations[*].Instances[*].InstanceId" \
        --output text 2>/dev/null
}

# Find security group by name
find_sg() {
    local name="$1"
    local result=$(aws ec2 describe-security-groups \
        --region "$AWS_REGION" \
        --filters "Name=group-name,Values=$name" \
        --query "SecurityGroups[0].GroupId" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find VPC by name
find_vpc() {
    local name="$1"
    local result=$(aws ec2 describe-vpcs \
        --region "$AWS_REGION" \
        --filters "Name=tag:Name,Values=$name" \
        --query "Vpcs[0].VpcId" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find subnet by name
find_subnet() {
    local name="$1"
    local result=$(aws ec2 describe-subnets \
        --region "$AWS_REGION" \
        --filters "Name=tag:Name,Values=$name" \
        --query "Subnets[0].SubnetId" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find NAT Gateway by name
find_nat() {
    local name="$1"
    local result=$(aws ec2 describe-nat-gateways \
        --region "$AWS_REGION" \
        --filter "Name=tag:Name,Values=$name" "Name=state,Values=available,pending" \
        --query "NatGateways[0].NatGatewayId" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find Internet Gateway by name
find_igw() {
    local name="$1"
    local result=$(aws ec2 describe-internet-gateways \
        --region "$AWS_REGION" \
        --filters "Name=tag:Name,Values=$name" \
        --query "InternetGateways[0].InternetGatewayId" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find Route Table by name
find_rt() {
    local name="$1"
    local result=$(aws ec2 describe-route-tables \
        --region "$AWS_REGION" \
        --filters "Name=tag:Name,Values=$name" \
        --query "RouteTables[0].RouteTableId" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find Elastic IP by name
find_eip() {
    local name="$1"
    local result=$(aws ec2 describe-addresses \
        --region "$AWS_REGION" \
        --filters "Name=tag:Name,Values=$name" \
        --query "Addresses[0].AllocationId" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find ALB by name
find_alb() {
    local name="$1"
    local result=$(aws elbv2 describe-load-balancers \
        --region "$AWS_REGION" \
        --names "$name" \
        --query "LoadBalancers[0].LoadBalancerArn" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find Target Group by name
find_tg() {
    local name="$1"
    local result=$(aws elbv2 describe-target-groups \
        --region "$AWS_REGION" \
        --names "$name" \
        --query "TargetGroups[0].TargetGroupArn" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find ACM Certificate by domain
find_cert() {
    local domain="$1"
    local result=$(aws acm list-certificates \
        --region "$AWS_REGION" \
        --query "CertificateSummaryList[?DomainName=='$domain'].CertificateArn | [0]" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find Route53 Hosted Zone by domain
find_hosted_zone() {
    local domain="$1"
    local result=$(aws route53 list-hosted-zones-by-name \
        --dns-name "$domain" \
        --query "HostedZones[?Name=='${domain}.'].Id | [0]" \
        --output text 2>/dev/null | sed 's|/hostedzone/||')
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find Launch Template by name
find_lt() {
    local name="$1"
    local result=$(aws ec2 describe-launch-templates \
        --region "$AWS_REGION" \
        --launch-template-names "$name" \
        --query "LaunchTemplates[0].LaunchTemplateId" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Find ASG by name
find_asg() {
    local name="$1"
    local result=$(aws autoscaling describe-auto-scaling-groups \
        --region "$AWS_REGION" \
        --auto-scaling-group-names "$name" \
        --query "AutoScalingGroups[0].AutoScalingGroupName" \
        --output text 2>/dev/null)
    [ "$result" = "None" ] && echo "" || echo "$result"
}

# Check if IAM role exists
find_iam_role() {
    local name="$1"
    aws iam get-role --role-name "$name" --query "Role.RoleName" --output text 2>/dev/null || echo ""
}

# Check if IAM instance profile exists
find_iam_profile() {
    local name="$1"
    aws iam get-instance-profile --instance-profile-name "$name" --query "InstanceProfile.InstanceProfileName" --output text 2>/dev/null || echo ""
}

# Delete security group with retry (handles DependencyViolation)
delete_sg_with_retry() {
    local sg_id="$1"
    local sg_name="$2"
    local max_attempts=6
    local attempt=1

    while [ $attempt -le $max_attempts ]; do
        if aws ec2 delete-security-group --region "$AWS_REGION" --group-id "$sg_id" 2>/dev/null; then
            return 0
        fi

        # Check if it's a dependency violation (ENIs still attached)
        if [ $attempt -lt $max_attempts ]; then
            echo "    Retry $attempt/$max_attempts - waiting for ENIs to detach..."
            sleep 10
        fi
        attempt=$((attempt + 1))
    done

    return 1
}
