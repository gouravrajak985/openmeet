import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import { getAvatarUrl } from "@/lib/avatar";
import { Participant, RemoteParticipant } from "livekit-client";
import { useMeetingStore } from "@/store/useMeetingStore";
import { calculateLayout } from "./layoutEngine";
import { LayoutParticipant, LayoutScreenShare, LayoutResult, effectiveLayoutMode } from "./types";
import LayoutAnimator from "./LayoutAnimator";
import ParticipantTile from "../ParticipantTile";
import ScreenShareTile from "./ScreenShareTile";
import { BrandScreen } from "../brand-screen";

interface LayoutManagerProps {
  localParticipant: Participant | null;
  remoteParticipants: RemoteParticipant[];
  activeSpeaker: Participant | null;
  updateKey?: number;
  /** Shown when there is nothing to stage (e.g. webinar with no presenter yet). */
  emptyMessage?: string;
  /** Called when the "+N others" tile is clicked (e.g. to open the participants list). */
  onOverflowClick?: () => void;
  /** Shown full-stage when nobody has a camera on and nothing is shared. */
  brandName?: string | null;
  /**
   * Only give a tile to people whose camera is on. Screen shares still show
   * (and are not affected by the presenter's camera); audio is played
   * separately, so people with their camera off are still heard.
   */
  cameraOnly?: boolean;
  /** A side panel sits beside the stage: screen-share tiles move to a row on top. */
  sidePanelOpen?: boolean;
}

// The side panel beside the stage: its width when open (globals.css, .panel-inline[data-open]) and how long
// its slide takes (320 ms there), plus a little margin.
const PANEL_WIDTH_REM = 21;
const PANEL_SETTLE_MS = 380;

export const LayoutManager: React.FC<LayoutManagerProps> = ({
  localParticipant,
  remoteParticipants,
  activeSpeaker,
  updateKey,
  emptyMessage,
  onOverflowClick,
  brandName,
  cameraOnly = false,
  sidePanelOpen = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });

  // Connect layout store variables
  const {
    layoutMode: selectedLayoutMode,
    pinnedParticipantIds,
    togglePinParticipant,
    meetDetails,
  } = useMeetingStore();
  const layoutMode = effectiveLayoutMode(selectedLayoutMode, meetDetails?.type === "webinar");
  const pinnedSet = useMemo(() => new Set(pinnedParticipantIds), [pinnedParticipantIds]);

  // While the side panel slides open or shut, the stage's width changes on every frame. Laying the tiles
  // out again at each in-between width made them jitter: a different number of tiles fits each time, and
  // every new target restarted their glide. So during the slide the stage's sizes are ignored.
  const settlingUntil = useRef(0);

  // ResizeObserver to track container sizes in real-time
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver((entries) => {
      if (!entries || entries.length === 0) return;
      if (performance.now() < settlingUntil.current) return;
      const width = Math.floor(entries[0].contentRect.width);
      const height = Math.floor(entries[0].contentRect.height);
      setDimensions((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // When the panel starts opening or closing, lay the tiles out once for the stage's final width (the
  // panel's width taken off or given back) so they glide straight there, together with the panel; when the
  // slide is over, measure for real once, in case the guess was a little off.
  const panelWasOpen = useRef(sidePanelOpen);
  useLayoutEffect(() => {
    if (panelWasOpen.current === sidePanelOpen) return;
    panelWasOpen.current = sidePanelOpen;
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      return { width: Math.floor(rect.width), height: Math.floor(rect.height) };
    };
    const now = measure();
    const panel =
      PANEL_WIDTH_REM * parseFloat(getComputedStyle(document.documentElement).fontSize || "16");
    const width = Math.max(Math.floor(now.width + (sidePanelOpen ? -panel : panel)), 1);
    setDimensions({ width, height: now.height });
    settlingUntil.current = performance.now() + PANEL_SETTLE_MS;
    const timer = setTimeout(() => {
      settlingUntil.current = 0;
      const after = measure();
      setDimensions((prev) =>
        prev.width === after.width && prev.height === after.height ? prev : after,
      );
    }, PANEL_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [sidePanelOpen]);

  // 1. Gather all active participants and map to LayoutParticipant format
  const mappedParticipants = useMemo<LayoutParticipant[]>(() => {
    void updateKey;
    const list: LayoutParticipant[] = [];

    // Local participant
    if (localParticipant) {
      list.push({
        id: localParticipant.identity,
        name: localParticipant.name || localParticipant.identity,
        isLocal: true,
        isVideoEnabled: localParticipant.isCameraEnabled,
        isAudioEnabled: localParticipant.isMicrophoneEnabled,
        isHandRaised: useMeetingStore.getState().raisedHands.includes(localParticipant.identity),
        connectionQuality: localParticipant.connectionQuality,
      });
    }

    // Remote participants
    remoteParticipants.forEach((p) => {
      list.push({
        id: p.identity,
        name: p.name || p.identity,
        isLocal: false,
        isVideoEnabled: p.isCameraEnabled,
        isAudioEnabled: p.isMicrophoneEnabled,
        isHandRaised: new Set(useMeetingStore.getState().raisedHands).has(p.identity),
        connectionQuality: p.connectionQuality,
      });
    });

    return cameraOnly ? list.filter((p) => p.isVideoEnabled) : list;
  }, [localParticipant, remoteParticipants, updateKey, cameraOnly]);
  // People are here, just without a camera on (cameraOnly hid their tiles).
  const everyoneCameraOff = cameraOnly && (!!localParticipant || remoteParticipants.length > 0);

  // 2. Gather all active screen share publications
  const mappedScreenShares = useMemo<LayoutScreenShare[]>(() => {
    void updateKey;
    const list: LayoutScreenShare[] = [];

    // Local screen share
    if (localParticipant) {
      const localVideoPub = Array.from(localParticipant.videoTrackPublications.values()).find(
        (pub) => pub.source === "screen_share" && pub.track,
      );
      const localAudioPub = Array.from(localParticipant.audioTrackPublications.values()).find(
        (pub) => pub.source === "screen_share_audio" && pub.track,
      );
      if (localVideoPub && localVideoPub.track) {
        list.push({
          id: localVideoPub.track.sid || `screen_share_${localParticipant.identity}`,
          participantId: localParticipant.identity,
          track: localVideoPub.track,
          audioTrack: localAudioPub?.track || undefined,
        });
      }
    }

    // Remote screen shares
    remoteParticipants.forEach((p) => {
      const remoteVideoPub = Array.from(p.videoTrackPublications.values()).find(
        (pub) => pub.source === "screen_share" && pub.track,
      );
      const remoteAudioPub = Array.from(p.audioTrackPublications.values()).find(
        (pub) => pub.source === "screen_share_audio" && pub.track,
      );
      if (remoteVideoPub && remoteVideoPub.track) {
        list.push({
          id: remoteVideoPub.track.sid || `screen_share_${p.identity}`,
          participantId: p.identity,
          track: remoteVideoPub.track,
          audioTrack: remoteAudioPub?.track || undefined,
        });
      }
    });

    return list;
  }, [localParticipant, remoteParticipants, updateKey]);

  // 3. Compute layout coordinates
  const layout = useMemo<LayoutResult>(() => {
    void updateKey;
    if (dimensions.width === 0 || dimensions.height === 0) return { items: [] };

    return calculateLayout({
      participants: mappedParticipants,
      screenShares: mappedScreenShares,
      pinnedUsers: pinnedParticipantIds,
      activeSpeakerId: activeSpeaker?.identity || null,
      viewportWidth: dimensions.width,
      viewportHeight: dimensions.height,
      mode: layoutMode,
      sidePanelOpen,
    });
  }, [
    mappedParticipants,
    mappedScreenShares,
    pinnedParticipantIds,
    activeSpeaker,
    dimensions,
    layoutMode,
    sidePanelOpen,
    updateKey,
  ]);

  // 4. Cap simultaneous camera decodes; tiles past the cap show their avatar instead.
  const virtualizedItems = useMemo(() => {
    let activeVideoCount = 0;
    const maxActiveVideos = 25;
    return layout.items.map((item) => {
      let isVirtual = false;
      // Your own preview is local (no decode cost), so it never counts against the cap.
      if (item.type === "video" && item.id !== localParticipant?.identity) {
        activeVideoCount++;
        if (activeVideoCount > maxActiveVideos) isVirtual = true;
      }
      return { ...item, isVirtual };
    });
  }, [layout.items, localParticipant]);

  // Map participant identities back to LiveKit objects for rendering
  const getParticipant = (identity: string): Participant | undefined => {
    if (localParticipant?.identity === identity) return localParticipant;
    return remoteParticipants.find((p) => p.identity === identity);
  };

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative overflow-hidden bg-md-surface/40 rounded-3xl"
    >
      {virtualizedItems.map((item) => {
        if (item.type === "overflow") {
          const hidden = (item.hiddenIds || [])
            .map(getParticipant)
            .filter(Boolean) as Participant[];
          return (
            <LayoutAnimator key={item.id} layout={item}>
              <button
                type="button"
                onClick={onOverflowClick}
                disabled={!onOverflowClick}
                className="w-full h-full rounded-2xl bg-md-surface-container border-2 border-md-outline-variant flex flex-col items-center justify-center gap-2 text-md-on-surface transition-colors enabled:hover:bg-md-surface-container-high enabled:cursor-pointer"
                title={onOverflowClick ? "Show everyone" : undefined}
              >
                <span className="flex -space-x-3">
                  {hidden.map((p) => (
                    <img
                      key={p.identity}
                      src={getAvatarUrl(p.name, p.identity)}
                      alt=""
                      className="w-9 h-9 rounded-full ring-2 ring-md-surface-container"
                    />
                  ))}
                </span>
                <span className="text-sm font-medium">+{item.hiddenCount} more</span>
              </button>
            </LayoutAnimator>
          );
        }
        if (item.type === "screen") {
          // Render Screen Share Tile
          const share = mappedScreenShares.find((s) => s.id === item.id);
          const presenter = getParticipant(share?.participantId || "");
          if (!share || !share.track || !presenter) return null;

          // Get presenter's camera video track for PiP overlay
          const presenterVideoPub = Array.from(presenter.videoTrackPublications.values()).find(
            (pub) => pub.source === "camera" && pub.track,
          );
          const presenterVideoTrack = presenterVideoPub?.track || null;

          return (
            <LayoutAnimator key={item.id} layout={item}>
              <ScreenShareTile
                track={share.track}
                audioTrack={share.audioTrack}
                presenterName={presenter.name || presenter.identity}
                presenterIdentity={presenter.identity}
                presenterVideoTrack={presenterVideoTrack}
              />
            </LayoutAnimator>
          );
        } else {
          // Render Participant Camera Tile
          const participant = getParticipant(item.id);
          if (!participant) return null;

          const isLocal = participant.identity === localParticipant?.identity;

          return (
            <LayoutAnimator key={item.id} layout={item}>
              <ParticipantTile
                participant={participant}
                isLocal={isLocal}
                isSpeaker={activeSpeaker?.identity === participant.identity}
                isVirtual={item.isVirtual}
                pinned={pinnedSet.has(participant.identity)}
                onPinToggle={() => togglePinParticipant(participant.identity)}
                tileWidth={item.width}
                tileHeight={item.height}
                updateKey={updateKey}
              />
            </LayoutAnimator>
          );
        }
      })}

      {/* Brand screen over the tiles (they stay mounted: remote audio plays from them). */}
      {brandName &&
        mappedScreenShares.length === 0 &&
        !mappedParticipants.some((p) => p.isVideoEnabled) && (
          <BrandScreen
            name={brandName}
            note={mappedParticipants.length === 0 ? emptyMessage : undefined}
          />
        )}

      {!brandName &&
        !everyoneCameraOff &&
        mappedParticipants.length === 0 &&
        mappedScreenShares.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-md-on-surface-variant text-sm animate-fade-in">
            {emptyMessage ? (
              <>
                <span className="w-4 h-4 rounded-full border-2 border-md-primary/60 border-t-transparent animate-spin" />
                <span>{emptyMessage}</span>
              </>
            ) : (
              <span>No participants in call</span>
            )}
          </div>
        )}
    </div>
  );
};

export default React.memo(LayoutManager);
