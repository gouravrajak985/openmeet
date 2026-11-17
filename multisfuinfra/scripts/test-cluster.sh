#!/bin/bash
# test-cluster.sh - Comprehensive multi-node cluster test
# Tests: cross-node joins, egress, ingress across all permutations

set -e

SCRIPT_DIR="$(dirname "$0")"
cd "$SCRIPT_DIR"

# ============================================================================
# CONFIGURATION (from environment variables)
# ============================================================================

# Required environment variables:
#   LIVEKIT_URL        - SFU WebSocket URL (e.g., https://sfu.sherymeet.online)
#   LIVEKIT_API_KEY    - API key for authentication
#   LIVEKIT_API_SECRET - API secret for authentication
#
# Optional:
#   WHIP_URL           - WHIP ingress URL (defaults to whip.{domain})

LIVEKIT_URL="${LIVEKIT_URL}"
LIVEKIT_API_KEY="${LIVEKIT_API_KEY}"
LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET}"
WHIP_URL="${WHIP_URL}"

# Test configuration
ROOM1="test-room-1-$(date +%s)"
ROOM2="test-room-2-$(date +%s)"
TEST_DURATION=10  # seconds to keep participants connected
EGRESS_DURATION=5 # seconds to run egress

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'
BOLD='\033[1m'

# Results tracking
PASSED=0
FAILED=0
RESULTS=()

# ============================================================================
# HELPER FUNCTIONS
# ============================================================================

log_test() {
    echo -e "\n${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "${BOLD}TEST: $1${NC}"
    echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
}

log_pass() {
    echo -e "  ${GREEN}✔ PASS${NC}: $1"
    ((PASSED++))
    RESULTS+=("PASS: $1")
}

log_fail() {
    echo -e "  ${RED}✘ FAIL${NC}: $1"
    ((FAILED++))
    RESULTS+=("FAIL: $1")
}

log_info() {
    echo -e "  ${YELLOW}→${NC} $1"
}

log_detail() {
    echo -e "    $1"
}

check_prerequisites() {
    echo -e "\n${BOLD}Checking prerequisites...${NC}"

    if ! command -v lk &> /dev/null && ! command -v livekit-cli &> /dev/null; then
        echo -e "${RED}ERROR: livekit-cli (lk) not found. Install with: brew install livekit-cli${NC}"
        exit 1
    fi

    # Use lk if available, otherwise livekit-cli
    if command -v lk &> /dev/null; then
        LK_CMD="lk"
    else
        LK_CMD="livekit-cli"
    fi

    if [ -z "$LIVEKIT_URL" ]; then
        echo -e "${RED}ERROR: LIVEKIT_URL must be set${NC}"
        echo "Export: export LIVEKIT_URL=https://sfu.yourdomain.com"
        exit 1
    fi

    if [ -z "$LIVEKIT_API_KEY" ] || [ -z "$LIVEKIT_API_SECRET" ]; then
        echo -e "${RED}ERROR: LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set${NC}"
        echo "Export: export LIVEKIT_API_KEY=xxx LIVEKIT_API_SECRET=yyy"
        exit 1
    fi

    echo -e "  ${GREEN}✔${NC} CLI: $LK_CMD"
    echo -e "  ${GREEN}✔${NC} URL: $LIVEKIT_URL"
    echo -e "  ${GREEN}✔${NC} API Key: ${LIVEKIT_API_KEY:0:10}..."
}

# Create a room
create_room() {
    local room_name="$1"
    log_info "Creating room: $room_name"

    $LK_CMD room create --name "$room_name" \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>&1 | grep -E "(sid|name|error)" || true
}

# Delete a room
delete_room() {
    local room_name="$1"
    $LK_CMD room delete --name "$room_name" \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>/dev/null || true
}

# Join a room and return success/failure
join_room() {
    local room_name="$1"
    local identity="$2"
    local duration="$3"
    local log_file="/tmp/join-${room_name}-${identity}.log"

    log_info "Joining room '$room_name' as '$identity' for ${duration}s..."

    # Run join in background (no timeout command needed)
    $LK_CMD room join \
        --room "$room_name" \
        --identity "$identity" \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" \
        > "$log_file" 2>&1 &

    local pid=$!
    sleep "$duration"
    kill $pid 2>/dev/null || true
    wait $pid 2>/dev/null || true

    # Check if connected successfully
    if grep -q "connected to room" "$log_file"; then
        log_detail "Connected successfully"
        return 0
    else
        log_detail "Connection failed. Log:"
        cat "$log_file" | head -20
        return 1
    fi
}

# Join room with publish (audio)
join_room_publish() {
    local room_name="$1"
    local identity="$2"
    local duration="$3"
    local log_file="/tmp/join-pub-${room_name}-${identity}.log"

    log_info "Joining room '$room_name' as '$identity' with publish for ${duration}s..."

    $LK_CMD room join \
        --room "$room_name" \
        --identity "$identity" \
        --publish \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" \
        > "$log_file" 2>&1 &

    local pid=$!
    sleep "$duration"
    kill $pid 2>/dev/null || true
    wait $pid 2>/dev/null || true

    if grep -q "connected to room" "$log_file"; then
        return 0
    else
        return 1
    fi
}

# List participants in a room
list_participants() {
    local room_name="$1"
    $LK_CMD room list-participants --room "$room_name" \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>&1
}

# Get room info
get_room_info() {
    local room_name="$1"
    $LK_CMD room list --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>&1 | grep -A5 "$room_name" || echo "Room not found"
}

# Start room composite egress
start_egress() {
    local room_name="$1"
    local output_file="$2"

    log_info "Starting egress for room: $room_name"

    $LK_CMD egress start room-composite \
        --room "$room_name" \
        --file "$output_file" \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>&1
}

# List active egresses
list_egress() {
    $LK_CMD egress list \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>&1
}

# Stop egress
stop_egress() {
    local egress_id="$1"
    $LK_CMD egress stop --id "$egress_id" \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>&1 || true
}

# Test WHIP ingress
test_whip_ingress() {
    local room_name="$1"
    local identity="$2"

    log_info "Creating WHIP ingress for room: $room_name, identity: $identity"

    $LK_CMD ingress create \
        --room "$room_name" \
        --name "whip-$identity" \
        --participant-identity "$identity" \
        --participant-name "$identity" \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>&1
}

# List ingresses
list_ingress() {
    $LK_CMD ingress list \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>&1
}

# Delete ingress
delete_ingress() {
    local ingress_id="$1"
    $LK_CMD ingress delete --id "$ingress_id" \
        --url "$LIVEKIT_URL" \
        --api-key "$LIVEKIT_API_KEY" \
        --api-secret "$LIVEKIT_API_SECRET" 2>&1 || true
}

# ============================================================================
# TEST CASES
# ============================================================================

test_1_create_rooms() {
    log_test "1. Create Two Rooms"

    create_room "$ROOM1"
    if [ $? -eq 0 ]; then
        log_pass "Created $ROOM1"
    else
        log_fail "Failed to create $ROOM1"
    fi

    create_room "$ROOM2"
    if [ $? -eq 0 ]; then
        log_pass "Created $ROOM2"
    else
        log_fail "Failed to create $ROOM2"
    fi
}

test_2_single_participant_join() {
    log_test "2. Single Participant Join (Each Room)"

    # Join Room1
    if join_room "$ROOM1" "user1-room1" 8; then
        log_pass "Participant joined $ROOM1"
    else
        log_fail "Participant failed to join $ROOM1"
    fi

    # Join Room2
    if join_room "$ROOM2" "user1-room2" 8; then
        log_pass "Participant joined $ROOM2"
    else
        log_fail "Participant failed to join $ROOM2"
    fi
}

test_3_multi_participant_same_room() {
    log_test "3. Multiple Participants Same Room (Cross-Node Test)"

    log_info "Starting 3 participants joining $ROOM1 simultaneously..."

    # Start multiple joins in parallel (they may hit different nodes)
    join_room "$ROOM1" "user-a" 8 &
    PID1=$!
    sleep 1
    join_room "$ROOM1" "user-b" 7 &
    PID2=$!
    sleep 1
    join_room "$ROOM1" "user-c" 6 &
    PID3=$!

    # Wait for all
    wait $PID1
    R1=$?
    wait $PID2
    R2=$?
    wait $PID3
    R3=$?

    if [ $R1 -eq 0 ] && [ $R2 -eq 0 ] && [ $R3 -eq 0 ]; then
        log_pass "All 3 participants joined $ROOM1 (cross-node signaling works)"
    else
        log_fail "Some participants failed to join (R1=$R1, R2=$R2, R3=$R3)"
    fi
}

test_4_concurrent_rooms() {
    log_test "4. Concurrent Participants in Different Rooms"

    # Join both rooms simultaneously
    join_room "$ROOM1" "concurrent-user1" 6 &
    PID1=$!
    join_room "$ROOM2" "concurrent-user2" 6 &
    PID2=$!

    wait $PID1
    R1=$?
    wait $PID2
    R2=$?

    if [ $R1 -eq 0 ]; then
        log_pass "Concurrent join to $ROOM1 succeeded"
    else
        log_fail "Concurrent join to $ROOM1 failed"
    fi

    if [ $R2 -eq 0 ]; then
        log_pass "Concurrent join to $ROOM2 succeeded"
    else
        log_fail "Concurrent join to $ROOM2 failed"
    fi
}

test_5_rapid_join_leave() {
    log_test "5. Rapid Join/Leave Cycles"

    local success=0
    local total=3

    for i in $(seq 1 $total); do
        log_info "Cycle $i/$total"
        if join_room "$ROOM1" "rapid-user-$i" 5; then
            ((success++))
        fi
    done

    if [ $success -eq $total ]; then
        log_pass "All $total rapid join/leave cycles succeeded"
    else
        log_fail "Only $success/$total rapid join/leave cycles succeeded"
    fi
}

test_6_egress_room1() {
    log_test "6. Egress - Room 1"

    # First, have a participant publishing
    log_info "Starting publisher in $ROOM1..."
    join_room_publish "$ROOM1" "egress-publisher-1" 15 &
    PUB_PID=$!
    sleep 3

    # Start egress
    log_info "Starting room composite egress..."
    EGRESS_OUTPUT=$(start_egress "$ROOM1" "s3://test-bucket/room1-$(date +%s).mp4" 2>&1)
    echo "$EGRESS_OUTPUT"

    EGRESS_ID=$(echo "$EGRESS_OUTPUT" | grep -oE 'EG_[a-zA-Z0-9]+' | head -1)

    if [ -n "$EGRESS_ID" ]; then
        log_pass "Egress started for $ROOM1 (ID: $EGRESS_ID)"
        sleep $EGRESS_DURATION
        stop_egress "$EGRESS_ID"
        log_info "Egress stopped"
    else
        log_fail "Failed to start egress for $ROOM1"
        log_detail "Output: $EGRESS_OUTPUT"
    fi

    kill $PUB_PID 2>/dev/null || true
    wait $PUB_PID 2>/dev/null || true
}

test_7_egress_room2() {
    log_test "7. Egress - Room 2"

    join_room_publish "$ROOM2" "egress-publisher-2" 15 &
    PUB_PID=$!
    sleep 3

    EGRESS_OUTPUT=$(start_egress "$ROOM2" "s3://test-bucket/room2-$(date +%s).mp4" 2>&1)
    echo "$EGRESS_OUTPUT"

    EGRESS_ID=$(echo "$EGRESS_OUTPUT" | grep -oE 'EG_[a-zA-Z0-9]+' | head -1)

    if [ -n "$EGRESS_ID" ]; then
        log_pass "Egress started for $ROOM2 (ID: $EGRESS_ID)"
        sleep $EGRESS_DURATION
        stop_egress "$EGRESS_ID"
    else
        log_fail "Failed to start egress for $ROOM2"
    fi

    kill $PUB_PID 2>/dev/null || true
    wait $PUB_PID 2>/dev/null || true
}

test_8_ingress_room1() {
    log_test "8. Ingress (WHIP) - Room 1"

    INGRESS_OUTPUT=$(test_whip_ingress "$ROOM1" "whip-streamer-1" 2>&1)
    echo "$INGRESS_OUTPUT"

    INGRESS_ID=$(echo "$INGRESS_OUTPUT" | grep -oE 'IN_[a-zA-Z0-9]+' | head -1)
    WHIP_ENDPOINT=$(echo "$INGRESS_OUTPUT" | grep -oE 'https://[^ ]+whip[^ ]*' | head -1)

    if [ -n "$INGRESS_ID" ]; then
        log_pass "Ingress created for $ROOM1 (ID: $INGRESS_ID)"
        log_detail "WHIP Endpoint: $WHIP_ENDPOINT"

        # Cleanup
        sleep 2
        delete_ingress "$INGRESS_ID"
    else
        log_fail "Failed to create ingress for $ROOM1"
    fi
}

test_9_ingress_room2() {
    log_test "9. Ingress (WHIP) - Room 2"

    INGRESS_OUTPUT=$(test_whip_ingress "$ROOM2" "whip-streamer-2" 2>&1)
    echo "$INGRESS_OUTPUT"

    INGRESS_ID=$(echo "$INGRESS_OUTPUT" | grep -oE 'IN_[a-zA-Z0-9]+' | head -1)

    if [ -n "$INGRESS_ID" ]; then
        log_pass "Ingress created for $ROOM2 (ID: $INGRESS_ID)"
        delete_ingress "$INGRESS_ID"
    else
        log_fail "Failed to create ingress for $ROOM2"
    fi
}

test_10_concurrent_egress_both_rooms() {
    log_test "10. Concurrent Egress - Both Rooms"

    # Publishers in both rooms
    join_room_publish "$ROOM1" "concurrent-pub-1" 20 &
    PUB1=$!
    join_room_publish "$ROOM2" "concurrent-pub-2" 20 &
    PUB2=$!
    sleep 3

    # Start egress in both rooms simultaneously
    EGRESS1=$(start_egress "$ROOM1" "s3://test/concurrent-1.mp4" 2>&1)
    EGRESS2=$(start_egress "$ROOM2" "s3://test/concurrent-2.mp4" 2>&1)

    EG1_ID=$(echo "$EGRESS1" | grep -oE 'EG_[a-zA-Z0-9]+' | head -1)
    EG2_ID=$(echo "$EGRESS2" | grep -oE 'EG_[a-zA-Z0-9]+' | head -1)

    if [ -n "$EG1_ID" ]; then
        log_pass "Concurrent egress started for $ROOM1"
    else
        log_fail "Concurrent egress failed for $ROOM1"
    fi

    if [ -n "$EG2_ID" ]; then
        log_pass "Concurrent egress started for $ROOM2"
    else
        log_fail "Concurrent egress failed for $ROOM2"
    fi

    sleep $EGRESS_DURATION

    # Cleanup
    [ -n "$EG1_ID" ] && stop_egress "$EG1_ID"
    [ -n "$EG2_ID" ] && stop_egress "$EG2_ID"
    kill $PUB1 $PUB2 2>/dev/null || true
    wait $PUB1 $PUB2 2>/dev/null || true
}

test_11_concurrent_ingress_both_rooms() {
    log_test "11. Concurrent Ingress - Both Rooms"

    ING1=$(test_whip_ingress "$ROOM1" "concurrent-whip-1" 2>&1)
    ING2=$(test_whip_ingress "$ROOM2" "concurrent-whip-2" 2>&1)

    ING1_ID=$(echo "$ING1" | grep -oE 'IN_[a-zA-Z0-9]+' | head -1)
    ING2_ID=$(echo "$ING2" | grep -oE 'IN_[a-zA-Z0-9]+' | head -1)

    if [ -n "$ING1_ID" ]; then
        log_pass "Concurrent ingress created for $ROOM1"
    else
        log_fail "Concurrent ingress failed for $ROOM1"
    fi

    if [ -n "$ING2_ID" ]; then
        log_pass "Concurrent ingress created for $ROOM2"
    else
        log_fail "Concurrent ingress failed for $ROOM2"
    fi

    # Cleanup
    [ -n "$ING1_ID" ] && delete_ingress "$ING1_ID"
    [ -n "$ING2_ID" ] && delete_ingress "$ING2_ID"
}

test_12_mixed_operations() {
    log_test "12. Mixed Operations (Join + Egress + Ingress simultaneously)"

    # Start participant
    join_room_publish "$ROOM1" "mixed-publisher" 25 &
    PUB_PID=$!
    sleep 2

    # Start another participant
    join_room "$ROOM1" "mixed-subscriber" 20 &
    SUB_PID=$!
    sleep 2

    # Start egress
    EGRESS=$(start_egress "$ROOM1" "s3://test/mixed.mp4" 2>&1)
    EG_ID=$(echo "$EGRESS" | grep -oE 'EG_[a-zA-Z0-9]+' | head -1)

    # Create ingress
    INGRESS=$(test_whip_ingress "$ROOM1" "mixed-whip" 2>&1)
    ING_ID=$(echo "$INGRESS" | grep -oE 'IN_[a-zA-Z0-9]+' | head -1)

    # Check participants
    sleep 3
    PARTICIPANTS=$(list_participants "$ROOM1" 2>&1)
    PART_COUNT=$(echo "$PARTICIPANTS" | grep -c "identity" || echo "0")

    log_info "Participants in room: $PART_COUNT"

    if [ "$PART_COUNT" -ge 2 ]; then
        log_pass "Multiple participants active during mixed operations"
    else
        log_fail "Expected at least 2 participants, got $PART_COUNT"
    fi

    if [ -n "$EG_ID" ]; then
        log_pass "Egress running during mixed operations"
    else
        log_fail "Egress not running"
    fi

    if [ -n "$ING_ID" ]; then
        log_pass "Ingress created during mixed operations"
    else
        log_fail "Ingress not created"
    fi

    # Cleanup
    sleep 5
    [ -n "$EG_ID" ] && stop_egress "$EG_ID"
    [ -n "$ING_ID" ] && delete_ingress "$ING_ID"
    kill $PUB_PID $SUB_PID 2>/dev/null || true
    wait $PUB_PID $SUB_PID 2>/dev/null || true
}

cleanup() {
    log_test "CLEANUP"

    log_info "Deleting test rooms..."
    delete_room "$ROOM1"
    delete_room "$ROOM2"

    log_info "Cleanup complete"
}

print_summary() {
    echo -e "\n${CYAN}══════════════════════════════════════════════════════════════${NC}"
    echo -e "${BOLD}                    TEST SUMMARY${NC}"
    echo -e "${CYAN}══════════════════════════════════════════════════════════════${NC}"
    echo ""
    echo -e "  ${GREEN}Passed: $PASSED${NC}"
    echo -e "  ${RED}Failed: $FAILED${NC}"
    echo -e "  Total:  $((PASSED + FAILED))"
    echo ""

    if [ $FAILED -gt 0 ]; then
        echo -e "${RED}Failed tests:${NC}"
        for result in "${RESULTS[@]}"; do
            if [[ "$result" == FAIL* ]]; then
                echo -e "  ${RED}✘${NC} ${result#FAIL: }"
            fi
        done
        echo ""
    fi

    if [ $FAILED -eq 0 ]; then
        echo -e "${GREEN}All tests passed!${NC}"
        exit 0
    else
        echo -e "${RED}Some tests failed.${NC}"
        exit 1
    fi
}

# ============================================================================
# MAIN
# ============================================================================

main() {
    echo -e "${CYAN}"
    echo "╔═══════════════════════════════════════════════════════════════╗"
    echo "║         AVIRRAV RTC - MULTI-NODE CLUSTER TEST                 ║"
    echo "╚═══════════════════════════════════════════════════════════════╝"
    echo -e "${NC}"

    check_prerequisites

    # Mark tests as started (for cleanup trap)
    TESTS_STARTED=true

    echo ""
    echo -e "${BOLD}Test Configuration:${NC}"
    echo -e "  Room 1: $ROOM1"
    echo -e "  Room 2: $ROOM2"
    echo -e "  SFU URL: $LIVEKIT_URL"
    echo ""

    # Run all tests
    test_1_create_rooms
    test_2_single_participant_join
    test_3_multi_participant_same_room
    test_4_concurrent_rooms
    test_5_rapid_join_leave
    test_6_egress_room1
    test_7_egress_room2
    test_8_ingress_room1
    test_9_ingress_room2
    test_10_concurrent_egress_both_rooms
    test_11_concurrent_ingress_both_rooms
    test_12_mixed_operations

    cleanup
    print_summary
}

# Track if tests started (for cleanup)
TESTS_STARTED=false

cleanup_if_needed() {
    if [ "$TESTS_STARTED" = true ]; then
        cleanup
    fi
}

# Handle Ctrl+C
trap cleanup_if_needed EXIT

# Parse arguments
case "${1:-}" in
    --help|-h)
        echo "Usage: $0 [OPTIONS]"
        echo ""
        echo "Options:"
        echo "  --quick          Run quick tests only (1-5)"
        echo "  -h, --help       Show this help"
        echo ""
        echo "Required environment variables:"
        echo "  LIVEKIT_URL         SFU URL (e.g., https://sfu.sherymeet.online)"
        echo "  LIVEKIT_API_KEY     API key"
        echo "  LIVEKIT_API_SECRET  API secret"
        echo ""
        echo "Example:"
        echo "  export LIVEKIT_URL=https://sfu.sherymeet.online"
        echo "  export LIVEKIT_API_KEY=your-api-key"
        echo "  export LIVEKIT_API_SECRET=your-api-secret"
        echo "  ./test-cluster.sh"
        exit 0
        ;;
    --quick)
        check_prerequisites
        test_1_create_rooms
        test_2_single_participant_join
        test_3_multi_participant_same_room
        test_4_concurrent_rooms
        test_5_rapid_join_leave
        cleanup
        print_summary
        ;;
    *)
        main
        ;;
esac
