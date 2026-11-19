#!/bin/bash
# asg.sh - Run SheryMeet behind an Application Load Balancer with an Auto
# Scaling group, so it scales out on heavy traffic and replaces unhealthy
# servers automatically.
#
#   Browser ──HTTPS──▶ ALB (public subnets, ACM cert)
#                        │  HTTP :3000, health check /api/health
#                        ▼
#                 Auto Scaling group (private subnets, min..max t3.large)
#                 each server: Docker + sherymeet-app image from ECR,
#                 env pulled from Secrets Manager at boot (same as sm.sh)
#                        │ outbound via the VPC NAT gateway (one fixed IP)
#                        ▼
#                 MongoDB Atlas / Redis Cloud / S3 / LiveKit
#
# The app is stateless (Mongo, Redis, S3 hold all state), so any server can
# serve any request: no sticky sessions, no shared disk.
#
# Every step finds the resource first and only creates or fixes what's
# missing, so it is safe to re-run.
#
# Usage:
#   bash asg.sh              Create / verify everything
#   bash asg.sh --refresh    Zero-downtime replace of all servers (pull latest image)
#   bash asg.sh --status     Show servers, health and scaling state
#
# Settings come from .env.deploy (AWS_REGION, AWS_VPC_NAME, AWS_ECR_IMAGE,
# SHERYMEET_SECRET_MANAGER_NAME, SHERYMEET_DOMAIN, SHERYMEET_INSTANCE_TYPE).
# Optional overrides (defaults in brackets):
#   SHERYMEET_ASG_MIN [2]  SHERYMEET_ASG_MAX [10]
#   SHERYMEET_CPU_TARGET [60]   SHERYMEET_REQUESTS_PER_TARGET [30] (req/sec per instance)
#   SHERYMEET_INSTANCE_PROFILE [IAM_PROFILE_NAME, else SheryMeetEC2Profile]
# Resource names (all derived from SHERYMEET_ASG_PREFIX unless set):
#   SHERYMEET_ASG_PREFIX [SHERYMEET_INSTANCE_NAME, else sherymeet-app]
#   SHERYMEET_ALB_NAME [<prefix>-alb]        SHERYMEET_TG_NAME [<prefix>-tg]
#   SHERYMEET_ALB_SG_NAME [<prefix>-alb-sg]  SHERYMEET_ASG_SG_NAME [<prefix>-asg-sg]
#   SHERYMEET_LT_NAME [<prefix>-lt]          SHERYMEET_ASG_NAME [<prefix>-asg]
#   SHERYMEET_ASG_INSTANCE_NAME [same as SHERYMEET_ASG_NAME]
# Changing a name later makes the script create a NEW resource with that name;
# it does not rename or delete the old one.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

ENV_TMP=$(mktemp)
tr -d '\r' < "$PROJECT_ROOT/.env.deploy" > "$ENV_TMP"
set -a
# shellcheck disable=SC1090
source "$ENV_TMP"
set +a
rm -f "$ENV_TMP"

ACTION="deploy"
while [ $# -gt 0 ]; do
  case "$1" in
    --refresh) ACTION="refresh"; shift ;;
    --status)  ACTION="status"; shift ;;
    --help|-h)
      sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "Unknown option: $1 (try --help)"; exit 1 ;;
  esac
done

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BLUE='\033[0;34m'
CYAN='\033[0;36m'; BOLD='\033[1m'; NC='\033[0m'
log_step() { echo -e "\n${BLUE}${BOLD}[ STEP $1 ]${NC} ${CYAN}$2${NC}"; }
log_ok()   { echo -e "  ${GREEN}✔${NC} $1"; }
log_info() { echo -e "    $1"; }
log_warn() { echo -e "  ${YELLOW}⚠${NC}  $1"; }
log_err()  { echo -e "  ${RED}✘  ERROR: $1${NC}"; exit 1; }

for v in AWS_REGION AWS_VPC_NAME AWS_ECR_IMAGE SHERYMEET_SECRET_MANAGER_NAME SHERYMEET_DOMAIN SHERYMEET_INSTANCE_TYPE; do
  [ -n "${!v}" ] || log_err "$v is not set in .env.deploy"
done

R="$AWS_REGION"
ASG_MIN="${SHERYMEET_ASG_MIN:-2}"
ASG_MAX="${SHERYMEET_ASG_MAX:-10}"
CPU_TARGET="${SHERYMEET_CPU_TARGET:-60}"
REQ_TARGET="${SHERYMEET_REQUESTS_PER_TARGET:-30}"
PROFILE="${SHERYMEET_INSTANCE_PROFILE:-${IAM_PROFILE_NAME:-SheryMeetEC2Profile}}"   # created by sm.sh

# Resource names from .env.deploy (see header). Defaults keep the original
# sherymeet-app-* names when SHERYMEET_INSTANCE_NAME=sherymeet-app.
NAME_PREFIX="${SHERYMEET_ASG_PREFIX:-${SHERYMEET_INSTANCE_NAME:-sherymeet-app}}"
ALB_NAME="${SHERYMEET_ALB_NAME:-${NAME_PREFIX}-alb}"
TG_NAME="${SHERYMEET_TG_NAME:-${NAME_PREFIX}-tg}"
ALB_SG_NAME="${SHERYMEET_ALB_SG_NAME:-${NAME_PREFIX}-alb-sg}"
APP_SG_NAME="${SHERYMEET_ASG_SG_NAME:-${NAME_PREFIX}-asg-sg}"
LT_NAME="${SHERYMEET_LT_NAME:-${NAME_PREFIX}-lt}"
ASG_NAME="${SHERYMEET_ASG_NAME:-${NAME_PREFIX}-asg}"
INSTANCE_NAME="${SHERYMEET_ASG_INSTANCE_NAME:-${ASG_NAME}}"

# ALB and target group names: 1-32 chars, letters/digits/hyphens, no hyphen at either end.
for pair in "SHERYMEET_ALB_NAME:$ALB_NAME" "SHERYMEET_TG_NAME:$TG_NAME"; do
  var="${pair%%:*}"; val="${pair#*:}"
  if [ ${#val} -gt 32 ] || ! [[ "$val" =~ ^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$ ]]; then
    log_err "$var '$val' must be 1-32 letters, digits or hyphens (no hyphen at the ends). Shorten SHERYMEET_ASG_PREFIX or set $var."
  fi
done
# sm.sh --delete/--update terminate every instance named SHERYMEET_INSTANCE_NAME;
# Auto Scaling servers must not share that name.
if [ -n "${SHERYMEET_INSTANCE_NAME:-}" ] && [ "$INSTANCE_NAME" = "$SHERYMEET_INSTANCE_NAME" ]; then
  log_err "SHERYMEET_ASG_INSTANCE_NAME must differ from SHERYMEET_INSTANCE_NAME ('$SHERYMEET_INSTANCE_NAME'), or sm.sh --delete would terminate the scaled servers."
fi

none() { [ -z "$1" ] || [ "$1" = "None" ] || [ "$1" = "null" ]; }

# ───────────────────────────────────────────────────────────────────────────
# STATUS
# ───────────────────────────────────────────────────────────────────────────
do_status() {
  echo -e "${BOLD}SheryMeet scaling status${NC} (${R})"
  local tg_arn alb_dns
  alb_dns=$(aws elbv2 describe-load-balancers --region "$R" --names "$ALB_NAME" \
    --query 'LoadBalancers[0].DNSName' --output text 2>/dev/null || echo "")
  echo -e "  ALB:        ${CYAN}${alb_dns:-not created}${NC}"
  aws autoscaling describe-auto-scaling-groups --region "$R" --auto-scaling-group-names "$ASG_NAME" \
    --query 'AutoScalingGroups[0].[MinSize,DesiredCapacity,MaxSize]' --output text 2>/dev/null \
    | awk '{ if ($1 != "None") printf "  Servers:    min %s / desired %s / max %s\n", $1, $2, $3; else print "  Servers:    ASG not created" }'
  tg_arn=$(aws elbv2 describe-target-groups --region "$R" --names "$TG_NAME" \
    --query 'TargetGroups[0].TargetGroupArn' --output text 2>/dev/null || echo "")
  if ! none "$tg_arn"; then
    echo "  Health:"
    aws elbv2 describe-target-health --region "$R" --target-group-arn "$tg_arn" \
      --query 'TargetHealthDescriptions[].[Target.Id,TargetHealth.State,TargetHealth.Reason]' --output text \
      | awk '{printf "    %s  %s %s\n", $1, $2, ($3=="None"?"":$3)}'
  fi
  aws autoscaling describe-instance-refreshes --region "$R" --auto-scaling-group-name "$ASG_NAME" \
    --query 'InstanceRefreshes[0].[Status,PercentageComplete]' --output text 2>/dev/null \
    | awk '{ if ($1 != "None" && $1 != "") printf "  Last refresh: %s (%s%%)\n", $1, $2 }'
}

# ───────────────────────────────────────────────────────────────────────────
# REFRESH (zero downtime): launch new server, wait healthy, then remove old
# ───────────────────────────────────────────────────────────────────────────
do_refresh() {
  echo -e "${BOLD}Zero-downtime refresh of ${ASG_NAME}${NC}"
  local status out
  status=$(aws autoscaling describe-instance-refreshes --region "$R" --auto-scaling-group-name "$ASG_NAME" \
    --query 'InstanceRefreshes[0].Status' --output text 2>/dev/null || echo "None")
  if [ "$status" = "Pending" ] || [ "$status" = "InProgress" ]; then
    log_warn "A refresh is already in progress. Check: bash asg.sh --status"
    exit 0
  fi
  # SkipMatching=false: the image tag (:latest) doesn't change, so every
  # server must be replaced for the new image to be pulled.
  out=$(aws autoscaling start-instance-refresh --region "$R" --auto-scaling-group-name "$ASG_NAME" \
    --strategy Rolling \
    --preferences '{"MinHealthyPercentage":100,"MaxHealthyPercentage":200,"InstanceWarmup":180,"SkipMatching":false}' \
    --query InstanceRefreshId --output text) || log_err "Could not start refresh"
  log_ok "Refresh started: $out"
  log_info "New servers start, pass /api/health, then old ones are removed. Progress: bash asg.sh --status"
}

[ "$ACTION" = "status" ] && { do_status; exit 0; }
[ "$ACTION" = "refresh" ] && { do_refresh; exit 0; }

# ───────────────────────────────────────────────────────────────────────────
# DEPLOY / RECONCILE
# ───────────────────────────────────────────────────────────────────────────
echo -e "${BOLD}SheryMeet Auto Scaling + Load Balancer${NC}  region=${R}  domain=${SHERYMEET_DOMAIN}"

log_step 1 "Network"
VPC_ID=$(aws ec2 describe-vpcs --region "$R" --filters "Name=tag:Name,Values=$AWS_VPC_NAME" \
  --query 'Vpcs[0].VpcId' --output text)
none "$VPC_ID" && log_err "No VPC tagged Name=$AWS_VPC_NAME in $R"
# Public subnets: route 0.0.0.0/0 to an internet gateway. Private: to a NAT gateway.
subnets_routed_to() { # <igw|nat>
  local kind="$1" sid rt target
  for sid in $(aws ec2 describe-subnets --region "$R" --filters "Name=vpc-id,Values=$VPC_ID" \
      --query 'Subnets[].SubnetId' --output text); do
    rt=$(aws ec2 describe-route-tables --region "$R" --filters "Name=association.subnet-id,Values=$sid" \
      --query 'RouteTables[0].RouteTableId' --output text)
    none "$rt" && rt=$(aws ec2 describe-route-tables --region "$R" \
      --filters "Name=vpc-id,Values=$VPC_ID" "Name=association.main,Values=true" \
      --query 'RouteTables[0].RouteTableId' --output text)
    target=$(aws ec2 describe-route-tables --region "$R" --route-table-ids "$rt" \
      --query "RouteTables[0].Routes[?DestinationCidrBlock=='0.0.0.0/0'].[GatewayId,NatGatewayId]" --output text)
    case "$kind:$target" in
      igw:igw-*) echo "$sid" ;;
      nat:*nat-*) echo "$sid" ;;
    esac
  done
}
PUBLIC_SUBNETS=$(subnets_routed_to igw | sort | tr '\n' ' ')
PRIVATE_SUBNETS=$(subnets_routed_to nat | sort | tr '\n' ' ')
[ "$(echo $PUBLIC_SUBNETS | wc -w)" -ge 2 ] || log_err "Need 2+ public subnets in $AWS_VPC_NAME (found: $PUBLIC_SUBNETS)"
[ "$(echo $PRIVATE_SUBNETS | wc -w)" -ge 2 ] || log_err "Need 2+ private subnets with a NAT route in $AWS_VPC_NAME (found: $PRIVATE_SUBNETS)"
NAT_IP=$(aws ec2 describe-nat-gateways --region "$R" --filter "Name=vpc-id,Values=$VPC_ID" "Name=state,Values=available" \
  --query 'NatGateways[0].NatGatewayAddresses[0].PublicIp' --output text)
log_ok "VPC $VPC_ID ($AWS_VPC_NAME)"
log_info "public subnets (ALB):     $PUBLIC_SUBNETS"
log_info "private subnets (servers): $PRIVATE_SUBNETS"
log_info "servers reach the internet from NAT IP ${BOLD}$NAT_IP${NC}"

log_step 2 "Security groups"
ensure_sg() { # <name> <description> -> echoes id
  local id
  id=$(aws ec2 describe-security-groups --region "$R" \
    --filters "Name=group-name,Values=$1" "Name=vpc-id,Values=$VPC_ID" \
    --query 'SecurityGroups[0].GroupId' --output text)
  if none "$id"; then
    id=$(aws ec2 create-security-group --region "$R" --group-name "$1" --description "$2" \
      --vpc-id "$VPC_ID" --query GroupId --output text)
    aws ec2 create-tags --region "$R" --resources "$id" --tags "Key=Name,Value=$1"
  fi
  echo "$id"
}
allow() { # <sg> <port> <cidr|sg-id>  (adds rule if missing)
  local src_args out
  if [[ "$3" == sg-* ]]; then src_args=(--source-group "$3"); else src_args=(--cidr "$3"); fi
  if out=$(aws ec2 authorize-security-group-ingress --region "$R" --group-id "$1" \
      --protocol tcp --port "$2" "${src_args[@]}" 2>&1); then
    log_info "added rule: tcp $2 from $3"
  elif ! echo "$out" | grep -q "InvalidPermission.Duplicate"; then
    log_err "Could not add tcp $2 from $3 to $1: $out"
  fi
}
ALB_SG=$(ensure_sg "$ALB_SG_NAME" "SheryMeet app ALB: HTTP/HTTPS from internet")
allow "$ALB_SG" 80 0.0.0.0/0
allow "$ALB_SG" 443 0.0.0.0/0
APP_SG=$(ensure_sg "$APP_SG_NAME" "SheryMeet app servers: port 3000 from ALB only")
allow "$APP_SG" 3000 "$ALB_SG"
log_ok "ALB SG $ALB_SG (80/443 from anywhere)"
log_ok "App SG $APP_SG (3000 from ALB only; no SSH — use SSM Session Manager)"

log_step 3 "TLS certificate for $SHERYMEET_DOMAIN"
CERT_ARN=$(aws acm list-certificates --region "$R" --certificate-statuses PENDING_VALIDATION ISSUED \
  --query "CertificateSummaryList[?DomainName=='$SHERYMEET_DOMAIN'].CertificateArn | [0]" --output text)
if none "$CERT_ARN"; then
  CERT_ARN=$(aws acm request-certificate --region "$R" --domain-name "$SHERYMEET_DOMAIN" \
    --validation-method DNS --query CertificateArn --output text)
  log_ok "Certificate requested"
  sleep 8
fi
CERT_STATUS=$(aws acm describe-certificate --region "$R" --certificate-arn "$CERT_ARN" \
  --query Certificate.Status --output text)
if [ "$CERT_STATUS" = "ISSUED" ]; then
  log_ok "Certificate ISSUED: $CERT_ARN"
else
  read -r V_NAME V_VALUE <<< "$(aws acm describe-certificate --region "$R" --certificate-arn "$CERT_ARN" \
    --query 'Certificate.DomainValidationOptions[0].ResourceRecord.[Name,Value]' --output text)"
  log_warn "Certificate is $CERT_STATUS. Add this DNS record where $SHERYMEET_DOMAIN is hosted (Cloudflare: DNS only, not proxied):"
  log_info "Type:  CNAME"
  log_info "Name:  ${BOLD}${V_NAME%.}${NC}"
  log_info "Value: ${BOLD}${V_VALUE%.}${NC}"
  log_info "Then re-run this script; HTTPS is added once the certificate is issued."
fi

log_step 4 "Target group (HTTP :3000, health /api/health)"
TG_ARN=$(aws elbv2 describe-target-groups --region "$R" --names "$TG_NAME" \
  --query 'TargetGroups[0].TargetGroupArn' --output text 2>/dev/null || echo "")
if none "$TG_ARN"; then
  TG_ARN=$(aws elbv2 create-target-group --region "$R" --name "$TG_NAME" \
    --protocol HTTP --port 3000 --vpc-id "$VPC_ID" --target-type instance \
    --query 'TargetGroups[0].TargetGroupArn' --output text)
  log_ok "Target group created"
else
  [ "$(aws elbv2 describe-target-groups --region "$R" --target-group-arns "$TG_ARN" \
      --query 'TargetGroups[0].VpcId' --output text)" = "$VPC_ID" ] \
    || log_err "Target group $TG_NAME is in a different VPC; delete it and re-run"
  log_ok "Target group exists"
fi
aws elbv2 modify-target-group --region "$R" --target-group-arn "$TG_ARN" \
  --health-check-protocol HTTP --health-check-path /api/health --health-check-port traffic-port \
  --health-check-interval-seconds 15 --healthy-threshold-count 2 --unhealthy-threshold-count 3 \
  --matcher HttpCode=200 >/dev/null
# 30s draining lets in-flight requests finish when a server is removed
aws elbv2 modify-target-group-attributes --region "$R" --target-group-arn "$TG_ARN" \
  --attributes Key=deregistration_delay.timeout_seconds,Value=30 >/dev/null
log_ok "Health check /api/health every 15s; 30s connection draining"

log_step 5 "Load balancer"
ALB_ARN=$(aws elbv2 describe-load-balancers --region "$R" --names "$ALB_NAME" \
  --query 'LoadBalancers[0].LoadBalancerArn' --output text 2>/dev/null || echo "")
if none "$ALB_ARN"; then
  # shellcheck disable=SC2086
  ALB_ARN=$(aws elbv2 create-load-balancer --region "$R" --name "$ALB_NAME" --type application \
    --scheme internet-facing --subnets $PUBLIC_SUBNETS --security-groups "$ALB_SG" \
    --query 'LoadBalancers[0].LoadBalancerArn' --output text)
  log_ok "ALB created"
else
  [ "$(aws elbv2 describe-load-balancers --region "$R" --load-balancer-arns "$ALB_ARN" \
      --query 'LoadBalancers[0].VpcId' --output text)" = "$VPC_ID" ] \
    || log_err "ALB $ALB_NAME is in a different VPC; delete it and re-run"
  # shellcheck disable=SC2086
  aws elbv2 set-subnets --region "$R" --load-balancer-arn "$ALB_ARN" --subnets $PUBLIC_SUBNETS >/dev/null
  aws elbv2 set-security-groups --region "$R" --load-balancer-arn "$ALB_ARN" --security-groups "$ALB_SG" >/dev/null
  log_ok "ALB exists (subnets and security group verified)"
fi
aws elbv2 modify-load-balancer-attributes --region "$R" --load-balancer-arn "$ALB_ARN" \
  --attributes Key=idle_timeout.timeout_seconds,Value=120 Key=routing.http2.enabled,Value=true >/dev/null
ALB_DNS=$(aws elbv2 describe-load-balancers --region "$R" --load-balancer-arns "$ALB_ARN" \
  --query 'LoadBalancers[0].DNSName' --output text)
log_info "DNS: ${BOLD}$ALB_DNS${NC}"

listener_arn() { aws elbv2 describe-listeners --region "$R" --load-balancer-arn "$ALB_ARN" \
  --query "Listeners[?Port==\`$1\`].ListenerArn | [0]" --output text; }
HTTP_L=$(listener_arn 80)
HTTPS_L=$(listener_arn 443)
if [ "$CERT_STATUS" = "ISSUED" ]; then
  if none "$HTTPS_L"; then
    aws elbv2 create-listener --region "$R" --load-balancer-arn "$ALB_ARN" --protocol HTTPS --port 443 \
      --ssl-policy ELBSecurityPolicy-TLS13-1-2-2021-06 --certificates CertificateArn="$CERT_ARN" \
      --default-actions Type=forward,TargetGroupArn="$TG_ARN" >/dev/null
  else
    aws elbv2 modify-listener --region "$R" --listener-arn "$HTTPS_L" --protocol HTTPS --port 443 \
      --ssl-policy ELBSecurityPolicy-TLS13-1-2-2021-06 --certificates CertificateArn="$CERT_ARN" \
      --default-actions Type=forward,TargetGroupArn="$TG_ARN" >/dev/null
  fi
  REDIRECT='Type=redirect,RedirectConfig={Protocol=HTTPS,Port=443,StatusCode=HTTP_301}'
  if none "$HTTP_L"; then
    aws elbv2 create-listener --region "$R" --load-balancer-arn "$ALB_ARN" --protocol HTTP --port 80 \
      --default-actions "$REDIRECT" >/dev/null
  else
    aws elbv2 modify-listener --region "$R" --listener-arn "$HTTP_L" --default-actions "$REDIRECT" >/dev/null
  fi
  log_ok "HTTPS :443 -> servers, HTTP :80 -> redirect to HTTPS"
else
  # Until the certificate is issued, serve plain HTTP so the setup can be tested on the ALB DNS name.
  if none "$HTTP_L"; then
    aws elbv2 create-listener --region "$R" --load-balancer-arn "$ALB_ARN" --protocol HTTP --port 80 \
      --default-actions Type=forward,TargetGroupArn="$TG_ARN" >/dev/null
  fi
  log_warn "HTTP :80 only for now (testing). HTTPS is added on re-run after the certificate is issued."
fi

log_step 6 "Launch template"
AMI_ID=$(aws ssm get-parameter --region "$R" \
  --name /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id \
  --query Parameter.Value --output text)
ECR_REGION=$(echo "$AWS_ECR_IMAGE" | sed 's/.*\.ecr\.\([^.]*\)\.amazonaws\.com.*/\1/')
ECR_REGISTRY="${AWS_ECR_IMAGE%%/*}"
USERDATA_FILE=$(mktemp)
cat > "$USERDATA_FILE" <<EOF
#!/bin/bash
# SheryMeet app server (Auto Scaling). Same runtime as sm.sh, minus Caddy:
# the ALB terminates TLS and talks to the container on :3000.
set -euxo pipefail
exec > /var/log/sherymeet-boot.log 2>&1

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y unzip jq curl
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/awscliv2.zip
unzip -q /tmp/awscliv2.zip -d /tmp && /tmp/aws/install

aws ecr get-login-password --region "${ECR_REGION}" \
  | docker login --username AWS --password-stdin "${ECR_REGISTRY}"

mkdir -p /opt/sherymeet
aws secretsmanager get-secret-value --region "${R}" --secret-id "${SHERYMEET_SECRET_MANAGER_NAME}" \
  --query SecretString --output text \
  | jq -r 'to_entries[] | "\(.key)=\(.value)"' > /opt/sherymeet/app.env
chmod 600 /opt/sherymeet/app.env

docker pull "${AWS_ECR_IMAGE}"
docker run -d --name sherymeet --restart unless-stopped \
  -p 3000:3000 -e NODE_ENV=production --env-file /opt/sherymeet/app.env \
  --log-opt max-size=50m --log-opt max-file=3 \
  "${AWS_ECR_IMAGE}"
EOF
USERDATA_B64=$(base64 < "$USERDATA_FILE" | tr -d '\n')
rm -f "$USERDATA_FILE"

LT_DATA=$(jq -nc \
  --arg ami "$AMI_ID" --arg type "$SHERYMEET_INSTANCE_TYPE" --arg profile "$PROFILE" \
  --arg sg "$APP_SG" --arg ud "$USERDATA_B64" --arg name "$INSTANCE_NAME" '{
    ImageId: $ami, InstanceType: $type,
    IamInstanceProfile: {Name: $profile},
    SecurityGroupIds: [$sg],
    UserData: $ud,
    MetadataOptions: {HttpTokens: "required", HttpPutResponseHopLimit: 2},
    Monitoring: {Enabled: true},
    BlockDeviceMappings: [{DeviceName: "/dev/sda1", Ebs: {VolumeSize: 30, VolumeType: "gp3", Encrypted: true, DeleteOnTermination: true}}],
    TagSpecifications: [{ResourceType: "instance", Tags: [{Key: "Name", Value: $name}]}]
  }
  # "Unlimited" CPU credits exist only on burstable types (t2/t3/t3a/t4g); any
  # other type (e.g. m6i.xlarge) refuses to launch with it.
  | if ($type | test("^t[234]")) then . + {CreditSpecification: {CpuCredits: "unlimited"}} else . end')
LT_CHANGED=false
if aws ec2 describe-launch-templates --region "$R" --launch-template-names "$LT_NAME" >/dev/null 2>&1; then
  CUR=$(aws ec2 describe-launch-template-versions --region "$R" --launch-template-name "$LT_NAME" \
    --versions '$Latest' --query 'LaunchTemplateVersions[0].LaunchTemplateData' --output json \
    | jq -c '{ImageId, InstanceType, IamInstanceProfile: {Name: .IamInstanceProfile.Name}, SecurityGroupIds, UserData, Monitoring: {Enabled: (.Monitoring.Enabled // false)}, Credits: (.CreditSpecification.CpuCredits // null)}')
  WANT=$(echo "$LT_DATA" | jq -c '{ImageId, InstanceType, IamInstanceProfile, SecurityGroupIds, UserData, Monitoring, Credits: (.CreditSpecification.CpuCredits // null)}')
  if [ "$CUR" = "$WANT" ]; then
    log_ok "Launch template up to date"
  else
    # No --source-version: LT_DATA is the complete template, and copying from
    # $Latest would carry over settings this version must drop (e.g. CPU credits).
    aws ec2 create-launch-template-version --region "$R" --launch-template-name "$LT_NAME" \
      --launch-template-data "$LT_DATA" >/dev/null
    LT_CHANGED=true
    log_ok "Launch template updated (new version)"
  fi
else
  aws ec2 create-launch-template --region "$R" --launch-template-name "$LT_NAME" \
    --launch-template-data "$LT_DATA" >/dev/null
  log_ok "Launch template created"
fi
log_info "Ubuntu 24.04 ($AMI_ID), $SHERYMEET_INSTANCE_TYPE, profile $PROFILE"

log_step 7 "Auto Scaling group ($ASG_MIN..$ASG_MAX servers)"
SUBNET_CSV=$(echo $PRIVATE_SUBNETS | tr ' ' ',')
if none "$(aws autoscaling describe-auto-scaling-groups --region "$R" --auto-scaling-group-names "$ASG_NAME" \
    --query 'AutoScalingGroups[0].AutoScalingGroupName' --output text)"; then
  aws autoscaling create-auto-scaling-group --region "$R" --auto-scaling-group-name "$ASG_NAME" \
    --launch-template "LaunchTemplateName=$LT_NAME,Version=\$Latest" \
    --min-size "$ASG_MIN" --max-size "$ASG_MAX" --desired-capacity "$ASG_MIN" \
    --vpc-zone-identifier "$SUBNET_CSV" --target-group-arns "$TG_ARN" \
    --health-check-type ELB --health-check-grace-period 420 \
    --default-instance-warmup 180 \
    --tags "Key=Name,Value=$INSTANCE_NAME,PropagateAtLaunch=true"
  log_ok "ASG created ($ASG_MIN servers launching in private subnets)"
else
  DESIRED=$(aws autoscaling describe-auto-scaling-groups --region "$R" --auto-scaling-group-names "$ASG_NAME" \
    --query 'AutoScalingGroups[0].DesiredCapacity' --output text)
  [ "$DESIRED" -lt "$ASG_MIN" ] && DESIRED="$ASG_MIN"
  [ "$DESIRED" -gt "$ASG_MAX" ] && DESIRED="$ASG_MAX"
  aws autoscaling update-auto-scaling-group --region "$R" --auto-scaling-group-name "$ASG_NAME" \
    --launch-template "LaunchTemplateName=$LT_NAME,Version=\$Latest" \
    --min-size "$ASG_MIN" --max-size "$ASG_MAX" --desired-capacity "$DESIRED" \
    --vpc-zone-identifier "$SUBNET_CSV" --health-check-type ELB --health-check-grace-period 420 \
    --default-instance-warmup 180
  if ! aws autoscaling describe-auto-scaling-groups --region "$R" --auto-scaling-group-names "$ASG_NAME" \
      --query 'AutoScalingGroups[0].TargetGroupARNs' --output text | grep -q "$TG_ARN"; then
    aws autoscaling attach-load-balancer-target-groups --region "$R" --auto-scaling-group-name "$ASG_NAME" \
      --target-group-arns "$TG_ARN"
  fi
  log_ok "ASG synced (min $ASG_MIN, max $ASG_MAX, desired $DESIRED)"
  if [ "$LT_CHANGED" = true ]; then
    log_warn "Running servers use the old launch template. Run: bash asg.sh --refresh"
  fi
fi

log_step 8 "Scaling policies"
aws autoscaling put-scaling-policy --region "$R" --auto-scaling-group-name "$ASG_NAME" \
  --policy-name sherymeet-cpu-target --policy-type TargetTrackingScaling \
  --target-tracking-configuration "{\"PredefinedMetricSpecification\":{\"PredefinedMetricType\":\"ASGAverageCPUUtilization\"},\"TargetValue\":$CPU_TARGET}" >/dev/null
ALB_LABEL="${ALB_ARN#*:loadbalancer/}"
TG_LABEL="${TG_ARN#*:}"; TG_LABEL="${TG_LABEL#*:*:*:*:}"
# ALBRequestCountPerTarget counts requests per MINUTE per server, while
# REQ_TARGET is set in requests per SECOND, so convert (30 req/s -> 1800/min).
REQ_TARGET_PER_MIN=$((REQ_TARGET * 60))
if ! none "$(listener_arn 80)$(listener_arn 443)"; then
  aws autoscaling put-scaling-policy --region "$R" --auto-scaling-group-name "$ASG_NAME" \
    --policy-name sherymeet-requests-target --policy-type TargetTrackingScaling \
    --target-tracking-configuration "{\"PredefinedMetricSpecification\":{\"PredefinedMetricType\":\"ALBRequestCountPerTarget\",\"ResourceLabel\":\"${ALB_LABEL}/${TG_LABEL}\"},\"TargetValue\":$REQ_TARGET_PER_MIN}" >/dev/null
fi
log_ok "Scale out when average CPU > ${CPU_TARGET}% or > ${REQ_TARGET} req/sec (${REQ_TARGET_PER_MIN}/min) per server; scale in when quiet"

log_step 9 "CloudWatch alarms"
# Names match the alarms already live in AWS (sherymeet-cpu-high, ...), so a
# rerun updates them instead of creating duplicates.
ALARM_PREFIX="${SHERYMEET_ALARM_PREFIX:-sherymeet}"
# CPU High Alarm
aws cloudwatch put-metric-alarm --region "$R" \
  --alarm-name "${ALARM_PREFIX}-cpu-high" \
  --alarm-description "CPU usage above ${CPU_TARGET}% for ${ASG_NAME}" \
  --metric-name CPUUtilization \
  --namespace AWS/EC2 \
  --statistic Average \
  --period 60 \
  --threshold "$CPU_TARGET" \
  --comparison-operator GreaterThanThreshold \
  --evaluation-periods 2 \
  --dimensions Name=AutoScalingGroupName,Value="$ASG_NAME" >/dev/null

# CPU Low Alarm (for scale-in awareness)
aws cloudwatch put-metric-alarm --region "$R" \
  --alarm-name "${ALARM_PREFIX}-cpu-low" \
  --alarm-description "CPU usage below 30% for ${ASG_NAME}" \
  --metric-name CPUUtilization \
  --namespace AWS/EC2 \
  --statistic Average \
  --period 300 \
  --threshold 30 \
  --comparison-operator LessThanThreshold \
  --evaluation-periods 3 \
  --dimensions Name=AutoScalingGroupName,Value="$ASG_NAME" >/dev/null

# Request Count High Alarm
if ! none "$(listener_arn 80)$(listener_arn 443)"; then
  aws cloudwatch put-metric-alarm --region "$R" \
    --alarm-name "${ALARM_PREFIX}-requests-high" \
    --alarm-description "Request count above ${REQ_TARGET}/sec (${REQ_TARGET_PER_MIN}/min) per target" \
    --metric-name RequestCountPerTarget \
    --namespace AWS/ApplicationELB \
    --statistic Sum \
    --period 60 \
    --threshold "$REQ_TARGET_PER_MIN" \
    --comparison-operator GreaterThanThreshold \
    --evaluation-periods 2 \
    --dimensions Name=TargetGroup,Value="$TG_LABEL" >/dev/null
fi
log_ok "CloudWatch alarms created (cpu-high, cpu-low, requests-high)"

echo ""
echo -e "${GREEN}${BOLD}Done.${NC}"
echo -e "  Load balancer: ${CYAN}http$([ "$CERT_STATUS" = "ISSUED" ] && echo s)://$ALB_DNS${NC}"
echo -e "  Servers take ~5 minutes to boot. Watch: ${BOLD}bash asg.sh --status${NC}"
echo ""
echo -e "  ${BOLD}Before switching DNS:${NC}"
echo -e "  1. If MongoDB Atlas / Redis Cloud restrict IPs, allow the NAT IP ${BOLD}$NAT_IP${NC}"
echo -e "  2. When targets are healthy and the certificate is ISSUED, point ${BOLD}$SHERYMEET_DOMAIN${NC}"
echo -e "     at ${BOLD}$ALB_DNS${NC} (Cloudflare: CNAME, DNS only). Keep the old server running"
echo -e "     until traffic has moved, then stop it."
