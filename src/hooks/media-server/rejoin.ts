// Automatic rejoin after a lost connection.
//
// livekit-client first tries to resume the session and then to rejoin with the
// same URL and token (about 50 s in all). When the SFU node a participant was
// on dies, those attempts can keep reaching the dead node until the load
// balancer marks it unhealthy, and the client then gives up. This keeps trying
// for longer, each time with a fresh token through the load balancer, so the
// SFU places the participant on a healthy node.
//
// No React or app imports: the load test loads this same file in its browsers.
import { DisconnectReason, type Room } from "livekit-client";

/** Reasons that mean the participant should not come back on their own. */
const FINAL_REASONS = new Set<DisconnectReason | undefined>([
  DisconnectReason.CLIENT_INITIATED, // left, or the page closed the room
  DisconnectReason.DUPLICATE_IDENTITY, // joined again from another tab or device
  DisconnectReason.PARTICIPANT_REMOVED, // removed by the host
  DisconnectReason.ROOM_DELETED, // meeting ended
  DisconnectReason.ROOM_CLOSED, // meeting ended
  DisconnectReason.USER_REJECTED,
  DisconnectReason.USER_UNAVAILABLE,
]);

/** Whether a disconnect should be followed by an automatic rejoin. */
export function shouldRejoin(reason?: DisconnectReason): boolean {
  return !FINAL_REASONS.has(reason);
}

/** Wait before each attempt: 1, 2, 4, 8 s, then every 10 s. */
export const REJOIN_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];
export const REJOIN_REPEAT_DELAY_MS = 10_000;
/** How long to keep trying before showing "connection lost". */
export const REJOIN_WINDOW_MS = 3 * 60_000;

export type RejoinResult = "rejoined" | "ended" | "failed" | "aborted";

export interface RejoinOptions {
  room: Room;
  url: string;
  /**
   * A fresh join token. Resolves to null when the meeting is no longer active
   * (stop and show "ended"); throws when it could not be fetched (retry).
   */
  getToken: () => Promise<string | null>;
  signal: AbortSignal;
  onAttempt?: (attempt: number) => void;
  /** For tests. */
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const abortableSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

/**
 * Reconnects the same Room object (so listeners elsewhere in the app stay
 * attached) until it connects, the meeting ends, the window passes or the
 * caller aborts.
 */
export async function rejoinRoom(o: RejoinOptions): Promise<RejoinResult> {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? abortableSleep;
  const deadline = now() + REJOIN_WINDOW_MS;
  for (let attempt = 1; ; attempt++) {
    await sleep(REJOIN_DELAYS_MS[attempt - 1] ?? REJOIN_REPEAT_DELAY_MS, o.signal);
    if (o.signal.aborted) return "aborted";
    if (now() > deadline) return "failed";
    o.onAttempt?.(attempt);
    let token: string | null;
    try {
      token = await o.getToken();
    } catch {
      continue;
    }
    if (o.signal.aborted) return "aborted";
    if (token === null) return "ended";
    try {
      await o.room.connect(o.url, token);
      if (o.signal.aborted) {
        await o.room.disconnect();
        return "aborted";
      }
      return "rejoined";
    } catch {
      // node still unreachable, or the room refused the join: try again
    }
  }
}
