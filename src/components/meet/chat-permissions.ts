import { Room, RoomEvent } from "livekit-client";

/** Who a participant's or panelist's chat messages go to. Set by the host. */
export type ChatAudience = "everyone" | "host";

/**
 * Calls `sync` now and whenever the room metadata may have changed (update,
 * first connect, reconnect), so late joiners see the current settings.
 */
export function observeRoomMetadata(room: Room, sync: (metadata?: string) => void) {
  const run = () => sync(room.metadata);
  run();
  room.on(RoomEvent.RoomMetadataChanged, run);
  room.on(RoomEvent.Connected, run);
  room.on(RoomEvent.Reconnected, run);
  return () => {
    room.off(RoomEvent.RoomMetadataChanged, run);
    room.off(RoomEvent.Connected, run);
    room.off(RoomEvent.Reconnected, run);
  };
}

export function observeChatSetting(
  room: Room,
  onChange: (enabled: boolean) => void,
  onSlowModeChange?: (seconds: number) => void,
) {
  return observeRoomMetadata(room, (metadata) => {
    onChange(isChatEnabled(metadata));
    onSlowModeChange?.(getChatSlowModeSeconds(metadata));
  });
}

function parseRoomSettings(metadata?: string): Record<string, unknown> | null {
  if (!metadata) return {};
  try {
    const value = JSON.parse(metadata);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Whether participants and panelists may send reactions. On by default; off
 * only when the host saved `reactionsEnabled: false`. Unreadable metadata
 * keeps reactions on, since a reaction is harmless and the setting is unknown.
 */
export function isReactionsEnabled(metadata?: string): boolean {
  return parseRoomSettings(metadata)?.reactionsEnabled !== false;
}

/** Where non-admin chat goes: "host" only when the host chose hosts-only chat. */
export function getChatAudience(metadata?: string): ChatAudience {
  return parseRoomSettings(metadata)?.chatAudience === "host" ? "host" : "everyone";
}

/** Hosts and co-hosts may always react; others only while reactions are on. */
export function canSendReaction(isAdmin: boolean, metadata?: string): boolean {
  return isAdmin || isReactionsEnabled(metadata);
}

/**
 * The recipient a message is actually sent to. Hosts and co-hosts choose it;
 * participants and panelists always follow the host's chat audience setting.
 */
export function resolveChatRecipient(
  isAdmin: boolean,
  requested: ChatAudience,
  metadata?: string,
): ChatAudience {
  return isAdmin ? requested : getChatAudience(metadata);
}

export function getChatSlowModeSeconds(metadata?: string): number {
  if (!metadata) return 0;
  try {
    const value = JSON.parse(metadata);
    const seconds = value?.chatSlowModeSeconds;
    return Number.isInteger(seconds) && seconds >= 0 && seconds <= 300 ? seconds : 0;
  } catch {
    return 0;
  }
}

export function isChatEnabled(metadata?: string): boolean {
  if (!metadata) return true;
  try {
    const value = JSON.parse(metadata);
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? value.chatEnabled === undefined || value.chatEnabled === true
      : false;
  } catch {
    return false;
  }
}
