#!/bin/bash
# power.sh: stop the SheryMeet media servers when no class is running, and bring them back.
#
#   ./power.sh status                   show what is running now
#   ./power.sh down [--with-app] [-y] [--force] [--max-people N] [--dry-run]
#   ./power.sh up   [--with-app] [-y] [--sfu N] [--dry-run]
#
# down  1. refuses if people are in a meeting: asks LiveKit (ListRooms) for the participants in
#          every room; refuses above --max-people (default 0). If LiveKit can't be asked, falls back
#          to the SFU load balancer's connections in the last 10 min (refuses above 20; test calls,
#          scanners and new servers show up there too). --force skips the check.
#       2. saves each auto-scaling group's min/max/desired in a tag on the group (power:saved)
#       3. sets SFU and egress (recording) groups to 0/0/0, waits until their servers are gone
#       4. stops the Redis server (the SFUs' shared state; it keeps its data on disk)
#       (TURN DNS records are left as they are: --setup-turn needs a running SFU; `up` replaces them)
# up    1. starts Redis and waits until it is running
#       2. restores each group from its saved tag (or config.sh if no tag); --sfu N overrides the SFU count
#       3. waits until every SFU passes the load balancer health check
#       4. registers the new SFUs' TURN DNS records (./avirrav --setup-turn)
#
# --with-app also stops/starts the web app servers (sherymeet-app-asg). Without it the website
#   stays up all day (landing page, dashboard, registration); only meetings need the media servers.
# Kept running on purpose: load balancers, NAT gateway, VPC, DNS, certificates, ECR images, S3.
# Deleting those would make `up` slow and risky; together they cost about $100 a month.
#
# Exit codes: 0 ok, 1 error, 2 refused (live connections). Safe to run from a scheduled job (use -y).
# Start servers ~15 min before class: a new SFU needs ~4-6 min to boot and pass health checks.
set -euo pipefail
cd "$(dirname "$0")"
source ./config.sh
R="$AWS_REGION"
APP_ASG="${SHERYMEET_ASG_NAME:-sherymeet-app-asg}"
TAG_KEY="power:saved"   # value "min/max/desired" on each group while it is powered down

ACTION="${1:-}"; shift || true
WITH_APP=false; YES=false; FORCE=false; DRY=false; SFU_N=""; MAX_PEOPLE=0; MAX_CONN=20
while [ $# -gt 0 ]; do
  case "$1" in
    --with-app) WITH_APP=true ;;
    -y|--yes) YES=true ;;
    --force) FORCE=true ;;
    --dry-run) DRY=true ;;
    --sfu) SFU_N="${2:?--sfu needs a number}"; shift ;;
    --max-people) MAX_PEOPLE="${2:?--max-people needs a number}"; shift ;;
    *) echo "unknown option: $1" >&2; exit 1 ;;
  esac
  shift
done

log() { echo "[$(date -u +%H:%M:%S)] $*"; }
run() { if $DRY; then echo "  (dry-run) $*"; else "$@"; fi; }
die() { log "ERROR: $*"; exit 1; }

groups() { echo "$SFU_ASG_NAME $EGRESS_ASG_NAME"; $WITH_APP && echo "$APP_ASG"; true; }
default_size() { # group -> "min/max/desired" from config.sh / .env.deploy
  case "$1" in
    "$SFU_ASG_NAME") echo "$SFU_MIN/$SFU_MAX/$SFU_MIN" ;;
    "$EGRESS_ASG_NAME") echo "$EGRESS_MIN/$EGRESS_MAX/$EGRESS_MIN" ;;
    "$APP_ASG") echo "${SHERYMEET_ASG_MIN:-2}/${SHERYMEET_ASG_MAX:-20}/${SHERYMEET_ASG_MIN:-2}" ;;
  esac
}
size_of() { aws autoscaling describe-auto-scaling-groups --region "$R" --auto-scaling-group-names "$1" \
  --query 'AutoScalingGroups[0].[MinSize,MaxSize,DesiredCapacity]' --output text | tr '\t' '/'; }
saved_of() { aws autoscaling describe-tags --region "$R" --filters "Name=auto-scaling-group,Values=$1" "Name=key,Values=$TAG_KEY" \
  --query 'Tags[0].Value' --output text 2>/dev/null | grep -v '^None$' || true; }
in_service() { aws autoscaling describe-auto-scaling-groups --region "$R" --auto-scaling-group-names "$1" \
  --query 'length(AutoScalingGroups[0].Instances)' --output text; }
redis_id() { aws ec2 describe-instances --region "$R" --filters "Name=tag:Name,Values=$REDIS_INSTANCE_NAME" \
  "Name=instance-state-name,Values=pending,running,stopping,stopped" --query 'Reservations[0].Instances[0].[InstanceId,State.Name]' --output text; }
sfu_tg_arn() { aws elbv2 describe-target-groups --region "$R" --names "$SFU_TG_NAME" --query 'TargetGroups[0].TargetGroupArn' --output text; }

# live WebSocket (signalling) connections on the SFU load balancer, max over the last 10 min
live_connections() {
  local lb; lb=$(aws elbv2 describe-load-balancers --region "$R" --names "$ALB_NAME" --query 'LoadBalancers[0].LoadBalancerArn' --output text | sed 's#.*:loadbalancer/##')
  aws cloudwatch get-metric-statistics --region "$R" --namespace AWS/ApplicationELB --metric-name ActiveConnectionCount \
    --dimensions Name=LoadBalancer,Value="$lb" --start-time "$(date -u -v-10M +%FT%TZ 2>/dev/null || date -u -d '-10 min' +%FT%TZ)" \
    --end-time "$(date -u +%FT%TZ)" --period 60 --statistics Sum --query 'max(Datapoints[].Sum)' --output text | sed 's/None/0/; s/\..*//'
}

# people in meetings right now: LiveKit RoomService.ListRooms, signed with the production API key
# (read from SSM at run time, never stored). Prints the total, or nothing if LiveKit can't be asked.
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
live_people() {
  local key secret now hdr body sig jwt out
  key=$(aws ssm get-parameter --region "$R" --name "/${NAME_PREFIX}/livekit/api-key" --query Parameter.Value --output text 2>/dev/null) || return 0
  secret=$(aws ssm get-parameter --region "$R" --name "/${NAME_PREFIX}/livekit/api-secret" --with-decryption --query Parameter.Value --output text 2>/dev/null) || return 0
  now=$(date +%s)
  hdr=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
  body=$(printf '{"iss":"%s","sub":"power-check","nbf":%d,"exp":%d,"video":{"roomList":true}}' "$key" "$now" $((now + 60)) | b64url)
  sig=$(printf '%s.%s' "$hdr" "$body" | openssl dgst -sha256 -hmac "$secret" -binary | b64url)
  jwt="$hdr.$body.$sig"
  out=$(curl -sf --max-time 10 -X POST "https://${SFU_DOMAIN}/twirp/livekit.RoomService/ListRooms" \
    -H "Authorization: Bearer $jwt" -H "Content-Type: application/json" -d '{}') || return 0
  python3 -c 'import sys,json; print(sum(int(r.get("numParticipants",0) or 0) for r in json.load(sys.stdin).get("rooms",[])))' <<< "$out" 2>/dev/null || true
}

wait_empty() { # group
  for _ in $(seq 1 90); do [ "$(in_service "$1")" = 0 ] && return 0; sleep 10; done
  die "$1 still has servers after 15 min"
}
wait_healthy() { # target group arn, expected count
  local tg="$1" want="$2" n
  for _ in $(seq 1 90); do
    n=$(aws elbv2 describe-target-health --region "$R" --target-group-arn "$tg" \
      --query 'length(TargetHealthDescriptions[?TargetHealth.State==`healthy`])' --output text)
    log "  SFU healthy: $n/$want"; [ "$n" -ge "$want" ] && return 0; sleep 20
  done
  die "only $n/$want SFUs healthy after 30 min"
}
sync_turn_dns() { log "syncing TURN DNS records"; run ./avirrav --setup-turn >/dev/null 2>&1 || log "  WARN: --setup-turn failed; run it by hand"; }

status() {
  log "auto-scaling groups (min/max/desired | servers | saved while down):"
  for g in $SFU_ASG_NAME $EGRESS_ASG_NAME $APP_ASG; do
    printf "  %-38s %-10s %-3s %s\n" "$g" "$(size_of "$g")" "$(in_service "$g")" "$(saved_of "$g")"
  done
  log "redis: $(redis_id | tr '\t' ' ')"
  log "people in meetings now: $(p=$(live_people); echo "${p:-unknown (SFUs down?)}"); SFU connections (last 10 min max): $(live_connections)"
}

down() {
  if ! $FORCE; then
    local people; people=$(live_people)
    if [ -n "$people" ]; then
      [ "$people" -gt "$MAX_PEOPLE" ] && { log "REFUSED: $people people in meetings right now (limit $MAX_PEOPLE; use --force)"; exit 2; }
      log "people in meetings now: $people"
    else
      local conn; conn=$(live_connections)
      [ "${conn:-0}" -gt "$MAX_CONN" ] && { log "REFUSED: LiveKit not reachable and $conn SFU connections in the last 10 min (limit $MAX_CONN; use --force)"; exit 2; }
      log "LiveKit not reachable; SFU connections in the last 10 min: ${conn:-0} (limit $MAX_CONN)"
    fi
  fi
  if ! $YES && ! $DRY; then read -r -p "Stop $(groups | tr '\n' ' ')and Redis? Live meetings will drop. Type 'down': " a; [ "$a" = down ] || exit 1; fi
  for g in $(groups); do
    local cur; cur=$(size_of "$g")
    if [ "$cur" = "0/0/0" ]; then log "$g already down"; continue; fi
    log "$g: saving $cur, scaling to 0"
    run aws autoscaling create-or-update-tags --region "$R" --tags \
      "ResourceId=$g,ResourceType=auto-scaling-group,Key=$TAG_KEY,Value=$cur,PropagateAtLaunch=false"
    run aws autoscaling update-auto-scaling-group --region "$R" --auto-scaling-group-name "$g" --min-size 0 --max-size 0 --desired-capacity 0
  done
  if ! $DRY; then for g in $(groups); do wait_empty "$g"; log "$g: 0 servers"; done; fi
  read -r rid rstate <<< "$(redis_id)"
  if [ "$rid" != "None" ] && [ "$rstate" != "stopped" ]; then log "stopping Redis $rid"; run aws ec2 stop-instances --region "$R" --instance-ids "$rid" >/dev/null; fi
  log "down done"
}

up() {
  if ! $YES && ! $DRY; then read -r -p "Start $(groups | tr '\n' ' ')and Redis? Type 'up': " a; [ "$a" = up ] || exit 1; fi
  read -r rid rstate <<< "$(redis_id)"
  [ "$rid" = "None" ] && die "Redis server $REDIS_INSTANCE_NAME not found"
  if [ "$rstate" != "running" ]; then
    log "starting Redis $rid"; run aws ec2 start-instances --region "$R" --instance-ids "$rid" >/dev/null
    $DRY || aws ec2 wait instance-running --region "$R" --instance-ids "$rid"
    $DRY || sleep 20   # redis6 service start
  fi
  local sfu_want=0
  for g in $(groups); do
    local s; s=$(saved_of "$g"); [ -z "$s" ] && s=$(default_size "$g")
    IFS=/ read -r mn mx ds <<< "$s"
    if [ "$g" = "$SFU_ASG_NAME" ]; then [ -n "$SFU_N" ] && { mn="$SFU_N"; ds="$SFU_N"; }; [ "$mx" -lt "$ds" ] && mx="$ds"; sfu_want="$ds"; fi
    log "$g: restoring min $mn, max $mx, desired $ds"
    run aws autoscaling update-auto-scaling-group --region "$R" --auto-scaling-group-name "$g" --min-size "$mn" --max-size "$mx" --desired-capacity "$ds"
    run aws autoscaling delete-tags --region "$R" --tags "ResourceId=$g,ResourceType=auto-scaling-group,Key=$TAG_KEY"
  done
  $DRY || wait_healthy "$(sfu_tg_arn)" "$sfu_want"
  sync_turn_dns
  log "up done"
}

case "$ACTION" in
  status) status ;;
  down) down ;;
  up) up ;;
  *) sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
