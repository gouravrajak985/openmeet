import { Track } from "livekit-client";

export type LayoutMode = "grid" | "spotlight" | "sidebar" | "presenter" | "content-first" | "pip";

export interface LayoutParticipant {
  id: string; // Participant identity
  name: string;
  isLocal: boolean;
  isVideoEnabled: boolean;
  isAudioEnabled: boolean;
  isHandRaised: boolean;
  connectionQuality: string;
  lastSpokeAt?: number;
}

export interface LayoutScreenShare {
  id: string; // Screen share track ID or screen_share_${identity}
  participantId: string;
  track: Track;
  audioTrack?: Track; // Screen share audio track (if user shared with audio)
}

export interface LayoutItem {
  id: string; // ID of the tile (participant ID or screen share ID)
  type: "video" | "screen";
  x: number; // Left offset in pixels
  y: number; // Top offset in pixels
  width: number; // Width in pixels
  height: number; // Height in pixels
  zIndex: number;
}

export interface LayoutEngineParams {
  participants: LayoutParticipant[];
  screenShares: LayoutScreenShare[];
  pinnedUsers: string[];
  activeSpeakerId: string | null;
  viewportWidth: number;
  viewportHeight: number;
  mode: LayoutMode;
}

/** Webinars offer only these layouts; Presenter is their default. */
export const WEBINAR_LAYOUT_MODES: readonly LayoutMode[] = ["presenter", "spotlight"];

/**
 * The layout actually rendered. Webinars fall back to Presenter for any mode
 * they do not offer (e.g. the store's Grid default, or an embed request).
 * Presenter without a screen share renders the same tiled grid.
 */
export function effectiveLayoutMode(mode: LayoutMode, isWebinar: boolean): LayoutMode {
  return isWebinar && !WEBINAR_LAYOUT_MODES.includes(mode) ? "presenter" : mode;
}
