import { RoomServiceClient, Room } from "livekit-server-sdk";
import { config } from "../../utils/config";
const apiKey = config.LIVEKIT_API_KEY;
const apiSecret = config.LIVEKIT_API_SECRET;
const livekitUrl = config.LIVEKIT_URL;
const roomEmptyTimeout = config.ROOM_EMPTY_TIMEOUT;
const defaultMaxParticipants = config.MAX_PARTICIPANTS;

// Helper to generate a format like abc-defg-hij
function generateRoomCode(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz";
  const part = (len: number) =>
    Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  return `${part(3)}-${part(4)}-${part(3)}`;
}

// Create Room Service
export async function createRoom(
  roomName?: string,
  maxParticipants: number = defaultMaxParticipants,
  brandName?: string | null,
): Promise<Room> {
  if (!apiKey || !apiSecret || !livekitUrl) {
    throw new Error("LIVEKIT_API_KEY, LIVEKIT_API_SECRET, and LIVEKIT_URL must be set");
  }
  if (!roomName) {
    roomName = generateRoomCode();
  }
  // Convert wss:// to https://
  const host = livekitUrl.replace("wss://", "https://").replace("ws://", "http://");
  const roomService = new RoomServiceClient(host, apiKey, apiSecret);
  // Check if room already exists
  try {
    const existingRooms = await roomService.listRooms([roomName]);
    if (existingRooms.length > 0) {
      const existing = existingRooms[0];
      if (brandName) await addBrandName(roomService, existing, brandName);
      return existing;
    }
  } catch (error) {
    throw new Error("Failed to list rooms: " + error);
  }
  try {
    return await roomService.createRoom({
      name: roomName,
      emptyTimeout: Number(roomEmptyTimeout),
      maxParticipants,
      // Read by the app and the recorder for the brand screen.
      ...(brandName ? { metadata: JSON.stringify({ brandName }) } : {}),
    });
  } catch (error) {
    throw new Error("Failed to create room: " + error);
  }
}

// Adds the brand name to a live room's metadata, keeping other settings
// (chat lock, slow mode). Unreadable metadata is left alone.
async function addBrandName(service: RoomServiceClient, room: Room, brandName: string) {
  let metadata: Record<string, unknown> = {};
  if (room.metadata) {
    try {
      const parsed = JSON.parse(room.metadata);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
      metadata = parsed;
    } catch {
      return;
    }
  }
  if (metadata.brandName === brandName) return;
  try {
    await service.updateRoomMetadata(room.name, JSON.stringify({ ...metadata, brandName }));
  } catch {
    // The brand screen is cosmetic; never fail a session start over it.
  }
}

/** Puts the brand name on a live room if it is missing (e.g. the room was
 * re-created by a join after it emptied). No-op when the room does not exist. */
export async function ensureRoomBrandName(roomName: string, brandName?: string | null) {
  if (!brandName || !apiKey || !apiSecret || !livekitUrl) return;
  const host = livekitUrl.replace("wss://", "https://").replace("ws://", "http://");
  const roomService = new RoomServiceClient(host, apiKey, apiSecret);
  try {
    const [room] = await roomService.listRooms([roomName]);
    if (room) await addBrandName(roomService, room, brandName);
  } catch {
    // cosmetic only
  }
}
