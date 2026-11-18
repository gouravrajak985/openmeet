set -e

SCRIPT_DIR="$(dirname "$0")"
cd "$SCRIPT_DIR"

source ./config.sh
load_state

echo "============================================"
echo "    REDEPLOY SERVICES"
echo "============================================"
echo ""
echo "This will recreate SFU, Ingress, Egress ASGs"
echo "with updated configurations."
echo ""
echo "Current config:"
echo "  SFU Domain:     $SFU_DOMAIN"
echo "  WHIP Domain:    $WHIP_DOMAIN"
echo "  TURN Domain:    $TURN_DOMAIN"
echo "  Redis:          $REDIS_ENDPOINT"
echo ""

read -p "Continue? (y/n) " -n 1 -r
echo ""
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "Aborted."
    exit 0
fi

# Delete existing ASGs
echo ""
echo "Deleting existing Auto Scaling Groups..."
aws autoscaling delete-auto-scaling-group --auto-scaling-group-name "${NAME_PREFIX}-sfu-asg" --force-delete 2>/dev/null || true
aws autoscaling delete-auto-scaling-group --auto-scaling-group-name "${NAME_PREFIX}-ingress-asg" --force-delete 2>/dev/null || true
aws autoscaling delete-auto-scaling-group --auto-scaling-group-name "${NAME_PREFIX}-egress-asg" --force-delete 2>/dev/null || true

echo "Waiting for instances to terminate..."
sleep 45

# Delete existing Launch Templates
echo "Deleting existing Launch Templates..."
aws ec2 delete-launch-template --launch-template-name "${NAME_PREFIX}-sfu-lt" 2>/dev/null || true
aws ec2 delete-launch-template --launch-template-name "${NAME_PREFIX}-ingress-lt" 2>/dev/null || true
aws ec2 delete-launch-template --launch-template-name "${NAME_PREFIX}-egress-lt" 2>/dev/null || true

sleep 5

# Recreate with updated config
echo ""
echo "Creating new Launch Templates and ASGs..."
bash ./08-asg.sh

echo ""
echo "============================================"
echo "    REDEPLOYMENT COMPLETE!"
echo "============================================"
echo ""
echo "SFU URL:        wss://$SFU_DOMAIN"
echo "WHIP URL:       https://$WHIP_DOMAIN/whip"
echo "TURN Domain:    $TURN_DOMAIN"
echo ""
