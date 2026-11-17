#!/bin/bash
# rolling-refresh.sh - Rolling refresh of SFU, Ingress, Egress services
# Uses instance refresh for minimal downtime

set -e

SCRIPT_DIR="$(dirname "$0")"
cd "$SCRIPT_DIR"

source ./config.sh

# Parse arguments
SERVICES="all"
MIN_HEALTHY=50
WAIT=false

usage() {
    echo "Usage: $0 [OPTIONS]"
    echo ""
    echo "Trigger a rolling refresh of services with minimal downtime."
    echo ""
    echo "Options:"
    echo "  --sfu           Refresh SFU only"
    echo "  --ingress       Refresh Ingress only"
    echo "  --egress        Refresh Egress only"
    echo "  --all           Refresh all services (default)"
    echo "  --min-healthy N Minimum healthy percentage during refresh (default: 50)"
    echo "  --wait          Wait for refresh to complete"
    echo "  --status        Show current refresh status"
    echo "  -h, --help      Show this help"
    echo ""
    echo "Examples:"
    echo "  $0 --sfu                    # Refresh SFU only"
    echo "  $0 --all --min-healthy 75   # Refresh all, keep 75% healthy"
    echo "  $0 --sfu --wait             # Refresh SFU and wait for completion"
    echo "  $0 --status                 # Check refresh status"
}

while [[ $# -gt 0 ]]; do
    case $1 in
        --sfu)
            SERVICES="sfu"
            shift
            ;;
        --ingress)
            SERVICES="ingress"
            shift
            ;;
        --egress)
            SERVICES="egress"
            shift
            ;;
        --all)
            SERVICES="all"
            shift
            ;;
        --min-healthy)
            MIN_HEALTHY="$2"
            shift 2
            ;;
        --wait)
            WAIT=true
            shift
            ;;
        --status)
            echo "Checking instance refresh status..."
            echo ""
            for asg in "$SFU_ASG_NAME" "$INGRESS_ASG_NAME" "$EGRESS_ASG_NAME"; do
                echo "=== $asg ==="
                aws autoscaling describe-instance-refreshes \
                    --auto-scaling-group-name "$asg" \
                    --query 'InstanceRefreshes[0].{Status:Status,Progress:PercentageComplete,StartTime:StartTime}' \
                    --output table 2>/dev/null || echo "No refresh in progress"
                echo ""
            done
            exit 0
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "Unknown option: $1"
            usage
            exit 1
            ;;
    esac
done

echo "============================================"
echo "    ROLLING REFRESH"
echo "============================================"
echo ""
echo "Services: $SERVICES"
echo "Min Healthy: ${MIN_HEALTHY}%"
echo ""

# Build list of ASGs to refresh
ASGS_TO_REFRESH=()
case $SERVICES in
    sfu)
        ASGS_TO_REFRESH+=("$SFU_ASG_NAME")
        ;;
    ingress)
        ASGS_TO_REFRESH+=("$INGRESS_ASG_NAME")
        ;;
    egress)
        ASGS_TO_REFRESH+=("$EGRESS_ASG_NAME")
        ;;
    all)
        ASGS_TO_REFRESH+=("$SFU_ASG_NAME" "$INGRESS_ASG_NAME" "$EGRESS_ASG_NAME")
        ;;
esac

# Start instance refresh for each ASG
for asg in "${ASGS_TO_REFRESH[@]}"; do
    echo "Starting instance refresh for $asg..."

    # Check if refresh already in progress
    CURRENT_STATUS=$(aws autoscaling describe-instance-refreshes \
        --auto-scaling-group-name "$asg" \
        --query 'InstanceRefreshes[0].Status' \
        --output text 2>/dev/null || echo "None")

    if [[ "$CURRENT_STATUS" == "Pending" || "$CURRENT_STATUS" == "InProgress" ]]; then
        echo "  WARNING: Refresh already in progress (status: $CURRENT_STATUS)"
        echo "  Use --status to monitor or wait for completion"
        continue
    fi

    aws autoscaling start-instance-refresh \
        --auto-scaling-group-name "$asg" \
        --preferences "{
            \"MinHealthyPercentage\": $MIN_HEALTHY,
            \"InstanceWarmup\": 120
        }" \
        --output text

    echo "  Refresh started for $asg"
done

echo ""
echo "============================================"
echo "    REFRESH INITIATED"
echo "============================================"
echo ""
echo "Monitor progress with:"
echo "  $0 --status"
echo ""
echo "Or watch in AWS Console:"
echo "  https://${AWS_REGION}.console.aws.amazon.com/ec2/home?region=${AWS_REGION}#AutoScalingGroups:"
echo ""

# Optionally wait for completion
if [ "$WAIT" = true ]; then
    echo "Waiting for refresh to complete..."
    echo ""

    for asg in "${ASGS_TO_REFRESH[@]}"; do
        echo "Waiting for $asg..."
        while true; do
            STATUS=$(aws autoscaling describe-instance-refreshes \
                --auto-scaling-group-name "$asg" \
                --query 'InstanceRefreshes[0].Status' \
                --output text 2>/dev/null)

            PROGRESS=$(aws autoscaling describe-instance-refreshes \
                --auto-scaling-group-name "$asg" \
                --query 'InstanceRefreshes[0].PercentageComplete' \
                --output text 2>/dev/null)

            echo "  $asg: $STATUS (${PROGRESS}%)"

            if [[ "$STATUS" == "Successful" ]]; then
                echo "  $asg refresh completed successfully!"
                break
            elif [[ "$STATUS" == "Failed" || "$STATUS" == "Cancelled" ]]; then
                echo "  ERROR: $asg refresh $STATUS"
                exit 1
            fi

            sleep 30
        done
    done

    echo ""
    echo "All refreshes completed successfully!"
fi
