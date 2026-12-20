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
  // "overflow" is the "+N others" tile shown when a strip or grid can't fit everyone.
  type: "video" | "screen" | "overflow";
  x: number; // Left offset in pixels
  y: number; // Top offset in pixels
  width: number; // Width in pixels
  height: number; // Height in pixels
  zIndex: number;
  /** Overflow tiles only: how many people are hidden, and a few of them for the avatar stack. */
  hiddenCount?: number;
  hiddenIds?: string[];
}

export interface LayoutEngineParams {
  participants: LayoutParticipant[];
  screenShares: LayoutScreenShare[];
  pinnedUsers: string[];
  activeSpeakerId: string | null;
  viewportWidth: number;
  viewportHeight: number;
  mode: LayoutMode;
  /**
   * A side panel (chat, participants, settings) sits beside the stage. With a
   * screen share, the camera tiles then move to a row above it instead of a
   * column beside it, so the share keeps as much width as possible.
   */
  sidePanelOpen?: boolean;
}

export interface LayoutResult {
  items: LayoutItem[];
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
