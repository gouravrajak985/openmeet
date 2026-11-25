"use client";

import React, { memo, useEffect, useRef, useState } from "react";
import {
  Participant,
  Track,
  ParticipantEvent,
  RemoteTrackPublication,
  RemoteParticipant,
  VideoQuality,
} from "livekit-client";
import {
  Mic,
  MicOff,
  VideoOff,
  Hand,
  SignalHigh,
  SignalMedium,
  SignalLow,
  Pin,
  Maximize,
  Minimize,
} from "lucide-react";
import { useMeetingStore } from "@/store/useMeetingStore";
import { getAvatarUrl } from "@/lib/avatar";

interface ParticipantTileProps {
  participant: Participant;
  isLocal: boolean;
  className?: string;
  isSpeaker?: boolean;
  isVirtual?: boolean;
  pinned?: boolean;
  onPinToggle?: () => void;
  /** Room-wide change counter. Ignored: each tile listens to its own participant. */
  updateKey?: number;
  tileWidth?: number;
  tileHeight?: number;
}

function ParticipantTile({
  participant,
  isLocal,
  className = "",
  isSpeaker = false,
  isVirtual = false,
  pinned = false,
  onPinToggle,
  tileWidth,
  tileHeight,
}: ParticipantTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const tileRef = useRef<HTMLDivElement | null>(null);

  // Remote microphone audio is not played here: ConferenceRoom renders one
  // RemoteParticipantAudio per remote participant, so a speaker is heard in
  // every layout (spotlight, content-first, ...) even without a tile.
  const [videoTrack, setVideoTrack] = useState<Track | null>(null);
  const [, forceUpdate] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Fullscreen toggle handler
  const toggleFullscreen = async () => {
    if (!tileRef.current) return;

    try {
      if (!document.fullscreenElement) {
        await tileRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch (err) {}
  };

  // Listen for fullscreen changes (e.g., user presses Escape)
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  // In fullscreen, ask for the top simulcast layer; otherwise adaptive
  // streaming picks the layer that fits the tile.
  useEffect(() => {
    if (isLocal || !videoTrack || !isFullscreen) return;
    const pub = Array.from(participant.videoTrackPublications.values()).find(
      (p) => p.track === videoTrack,
    ) as RemoteTrackPublication | undefined;
    pub?.setVideoQuality?.(VideoQuality.HIGH);
  }, [videoTrack, participant, isLocal, isFullscreen]);

  // P2 FIX: On small screens (e.g., iPhone SE), adaptive streaming may pause
  // the host's camera. Use IntersectionObserver to detect visibility and
  // explicitly unpause/resubscribe when the tile comes into view.
  useEffect(() => {
    if (isLocal || !tileRef.current) return;
    if (!(participant instanceof RemoteParticipant)) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry?.isIntersecting) return;

        // Tile is visible - ensure video is enabled and subscribed
        for (const pub of participant.videoTrackPublications.values()) {
          const remotePub = pub as RemoteTrackPublication;
          if (remotePub.source !== Track.Source.Camera) continue;

          // Re-enable if adaptive streaming paused it
          if (remotePub.isSubscribed && !remotePub.isEnabled) {
            remotePub.setEnabled(true);
          }
          // Set to at least LOW quality for small tiles instead of pausing
          if (remotePub.isSubscribed && remotePub.setVideoQuality) {
            const minQuality =
              tileWidth && tileWidth < 200 ? VideoQuality.LOW : VideoQuality.MEDIUM;
            remotePub.setVideoQuality(minQuality);
          }
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(tileRef.current);
    return () => observer.disconnect();
  }, [participant, isLocal, tileWidth]);

  // Determine tile size mode for responsive styling
  const isCompact = (tileWidth && tileWidth < 180) || (tileHeight && tileHeight < 140);
  const isMedium =
    !isCompact && ((tileWidth && tileWidth < 280) || (tileHeight && tileHeight < 200));

  // Avatar scales with the tile so it never collides with the name and status badges.
  const avatarSize = Math.round(
    Math.max(24, Math.min(96, (tileHeight ?? 240) * 0.36, (tileWidth ?? 320) * 0.3)),
  );

  const raisedHands = useMeetingStore((state) => state.raisedHands);
  const isHandRaised = raisedHands.includes(participant.identity);

  // For the LOCAL tile the control-bar store state is the source of truth:
  // it flips instantly on click, while LiveKit's participant state only
  // updates after the async publish/mute round trip (camera re-acquisition
  // takes ~0.5-2s). Reading the store here keeps the tile's icons, avatar
  // overlay, and video visibility in lockstep with the control buttons.
  // Remote tiles stay event-driven — their truth only comes from the server.
  const storeAudioEnabled = useMeetingStore((state) => state.audioEnabled);
  const storeVideoEnabled = useMeetingStore((state) => state.videoEnabled);
  const audioMuted = isLocal ? !storeAudioEnabled : !participant.isMicrophoneEnabled;
  const videoMuted = isLocal ? !storeVideoEnabled : !participant.isCameraEnabled;

  // Force re-renders when tracks change
  useEffect(() => {
    // Initial sync - find camera track specifically (not screen share)
    const syncTracks = () => {
      // Helper to check if a track is valid and usable
      const isValidTrack = (track: Track | undefined): track is Track => {
        if (!track) return false;
        // Check if the track has a valid media stream track
        const mst = track.mediaStreamTrack;
        if (!mst) return false;
        // Skip ended tracks
        if (mst.readyState === "ended") return false;
        return true;
      };

      // Prefer camera source, fallback to any video track with a valid track object
      const vPub =
        Array.from(participant.videoTrackPublications.values()).find(
          (pub) => isValidTrack(pub.track) && pub.source === Track.Source.Camera,
        ) ||
        Array.from(participant.videoTrackPublications.values()).find((pub) =>
          isValidTrack(pub.track),
        );

      setVideoTrack(vPub?.track || null);
      // Mic/camera icons read participant state directly; refresh them.
      forceUpdate((n) => n + 1);
    };

    // Remote tracks are auto-subscribed. Only subscribe a track that is not,
    // e.g. a panelist who starts publishing after promotion. Never force
    // setEnabled(true): adaptive streaming pauses off-screen tiles and picks
    // the simulcast layer that fits the tile, which is what keeps CPU and
    // bandwidth down when many people are in the room.
    const pendingTimers: ReturnType<typeof setTimeout>[] = [];
    const ensureSubscribed = () => {
      if (isLocal || !(participant instanceof RemoteParticipant)) return false;
      let waiting = false;
      for (const pub of [
        ...participant.videoTrackPublications.values(),
        ...participant.audioTrackPublications.values(),
      ]) {
        const remotePub = pub as RemoteTrackPublication;
        if (!remotePub.trackSid) continue;
        if (!remotePub.isSubscribed) remotePub.setSubscribed(true);
        if (!remotePub.track) waiting = true;
      }
      return waiting;
    };

    // If a subscribed track has not arrived yet, check again a few times.
    const ensureSubscribedWithRetry = () => {
      if (!ensureSubscribed()) return;
      for (const delay of [300, 1000, 2500]) {
        pendingTimers.push(
          setTimeout(() => {
            ensureSubscribed();
            syncTracks();
          }, delay),
        );
      }
    };

    // Poll for track availability when we have publications but no track
    const checkForNewTracks = () => {
      const hasVideoPub = participant.videoTrackPublications.size > 0;
      const hasAudioPub = participant.audioTrackPublications.size > 0;
      const currentVideoTrack = Array.from(participant.videoTrackPublications.values()).find(
        (pub) => pub.track && pub.source === Track.Source.Camera,
      );
      const currentAudioTrack = Array.from(participant.audioTrackPublications.values()).find(
        (pub) => pub.track && pub.source === Track.Source.Microphone,
      );

      // If we have a publication but no track, something may be waiting to subscribe
      if ((hasVideoPub && !currentVideoTrack) || (hasAudioPub && !currentAudioTrack)) {
        ensureSubscribedWithRetry();
      }
    };

    syncTracks();
    ensureSubscribedWithRetry();

    // Event listeners (this effect runs once per participant, not per room event)
    const handleTrackSubscribed = () => syncTracks();
    const handleTrackUnsubscribed = () => syncTracks();
    const handleTrackMuted = () => syncTracks();
    const handleTrackUnmuted = () => syncTracks();

    // When a track is published, ensure we subscribe to it
    const handleTrackPublished = () => {
      checkForNewTracks();
      ensureSubscribedWithRetry();
      syncTracks();
    };

    // Handle subscription status changes (fires when track becomes available after subscription)
    const handleSubscriptionStatusChanged = () => syncTracks();
    // Role badge, name and signal icon change without a track event.
    const handleInfoChanged = () => forceUpdate((n) => n + 1);

    participant.on(ParticipantEvent.TrackSubscribed, handleTrackSubscribed);
    participant.on(ParticipantEvent.TrackUnsubscribed, handleTrackUnsubscribed);
    participant.on(ParticipantEvent.TrackPublished, handleTrackPublished);
    participant.on(ParticipantEvent.TrackUnpublished, syncTracks);
    participant.on(ParticipantEvent.TrackMuted, handleTrackMuted);
    participant.on(ParticipantEvent.TrackUnmuted, handleTrackUnmuted);
    participant.on(
      ParticipantEvent.TrackSubscriptionStatusChanged,
      handleSubscriptionStatusChanged,
    );
    // The local participant reports its own publishes with Local* events.
    participant.on(ParticipantEvent.LocalTrackPublished, syncTracks);
    participant.on(ParticipantEvent.LocalTrackUnpublished, syncTracks);
    participant.on(ParticipantEvent.ParticipantMetadataChanged, handleInfoChanged);
    participant.on(ParticipantEvent.ParticipantNameChanged, handleInfoChanged);
    participant.on(ParticipantEvent.ConnectionQualityChanged, handleInfoChanged);

    // One late check for a track that was published while this tile mounted.
    pendingTimers.push(setTimeout(checkForNewTracks, 1500));

    return () => {
      pendingTimers.forEach(clearTimeout);
      participant.off(ParticipantEvent.TrackSubscribed, handleTrackSubscribed);
      participant.off(ParticipantEvent.TrackUnsubscribed, handleTrackUnsubscribed);
      participant.off(ParticipantEvent.TrackPublished, handleTrackPublished);
      participant.off(ParticipantEvent.TrackUnpublished, syncTracks);
      participant.off(ParticipantEvent.TrackMuted, handleTrackMuted);
      participant.off(ParticipantEvent.TrackUnmuted, handleTrackUnmuted);
      participant.off(
        ParticipantEvent.TrackSubscriptionStatusChanged,
        handleSubscriptionStatusChanged,
      );
      participant.off(ParticipantEvent.LocalTrackPublished, syncTracks);
      participant.off(ParticipantEvent.LocalTrackUnpublished, syncTracks);
      participant.off(ParticipantEvent.ParticipantMetadataChanged, handleInfoChanged);
      participant.off(ParticipantEvent.ParticipantNameChanged, handleInfoChanged);
      participant.off(ParticipantEvent.ConnectionQualityChanged, handleInfoChanged);
    };
  }, [participant, isLocal]);

  // True only while the <video> element is actually receiving frames. The
  // camera takes ~0.5-2s to warm up after unmute (LiveKit stops the physical
  // camera on mute so the indicator light goes off); during that window we
  // keep showing the avatar instead of an empty grey video element.
  const [isVideoLive, setIsVideoLive] = useState(false);

  // Handle video element binding
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !videoTrack || isVirtual) return;

    const handleLive = () => setIsVideoLive(true);
    const handleDead = () => setIsVideoLive(false);
    el.addEventListener("loadeddata", handleLive);
    el.addEventListener("playing", handleLive);
    el.addEventListener("emptied", handleDead);

    videoTrack.attach(el);
    // If the element already has a decoded frame (e.g. re-mount of a live
    // track), mark it live on the next frame tick.
    const raf = requestAnimationFrame(() => {
      if (el.readyState >= 2) setIsVideoLive(true);
    });

    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("loadeddata", handleLive);
      el.removeEventListener("playing", handleLive);
      el.removeEventListener("emptied", handleDead);
      videoTrack.detach(el);
    };
  }, [videoTrack, isVirtual]);

  // When the camera turns off, reset the live flag so the next enable waits
  // for real frames again instead of unhiding a stale grey element.
  // A remote camera turning back on is the same track on an element that is
  // already playing, so "loadeddata"/"playing" never fire again: show the
  // video as soon as the element has frames, or it would stay hidden forever.
  // (Local unmute restarts the camera with a new track, which does fire them.)
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      if (videoMuted) {
        setIsVideoLive(false);
      } else if (!isLocal && (videoRef.current?.readyState ?? 0) >= 2) {
        setIsVideoLive(true);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [videoMuted, isLocal]);

  // Signal indicator helper
  const renderConnectionQuality = () => {
    const quality = participant.connectionQuality;
    const size = isCompact ? "w-2.5 h-2.5" : isMedium ? "w-3 h-3" : "w-4 h-4";
    if (quality === "excellent" || quality === "good") {
      return <SignalHigh className={`${size} text-green-500`} />;
    }
    if (quality === "poor") {
      return <SignalLow className={`${size} text-md-error`} />;
    }
    return <SignalMedium className={`${size} text-yellow-500`} />;
  };

  return (
    <div
      ref={tileRef}
      onDoubleClick={onPinToggle}
      className={`group relative w-full h-full bg-md-surface-container rounded-2xl overflow-hidden border-2 transition-colors duration-300 ${
        isSpeaker ? "border-md-primary" : "border-md-outline-variant"
      } ${isFullscreen ? "!rounded-none" : ""} ${className}`}
    >
      {/* Video element - always rendered for track attachment. While it waits for
          frames it is made transparent, never display:none: adaptive streaming
          pauses video attached to a hidden element, so a camera turned on after
          we joined would never send a frame and the tile would stay on the
          avatar until a refresh. The avatar overlay covers it meanwhile. */}
      {/* Parent's overflow-hidden clips to inner rounded shape automatically */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        style={{ imageRendering: "auto" }}
        className={`w-full h-full object-cover ${
          isLocal ? "transform -scale-x-100" : ""
        } ${videoMuted || !videoTrack || !isVideoLive || isVirtual ? "opacity-0" : ""}`}
      />

      {/* Avatar placeholder (camera off, or warming up before first frame) */}
      {(videoMuted || !videoTrack || !isVideoLive || isVirtual) && (
        <div className="w-full h-full flex flex-col items-center justify-center bg-md-surface-container/80 absolute inset-0">
          <img
            src={getAvatarUrl(participant.name, participant.identity)}
            alt={participant.name || participant.identity || "Participant"}
            style={{ width: avatarSize, height: avatarSize }}
            className="rounded-full transition-[width,height] duration-300"
          />
          {!isVirtual && !videoMuted && isLocal && !isCompact && (
            <span className="mt-3 inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-bold text-md-on-surface-variant animate-fade-in">
              <span className="w-3 h-3 rounded-full border-2 border-md-primary/60 border-t-transparent animate-spin" />
              Starting camera...
            </span>
          )}
        </div>
      )}

      {/* Audio element for remote tracks (always mounted, only active for remote tracks via ref attachment) */}

      {/* Top Indicators Overlay */}
      <div
        className={`absolute ${isCompact ? "top-1.5 left-1.5 right-1.5" : isMedium ? "top-2 left-2 right-2" : "top-4 left-4 right-4"} flex justify-between items-start pointer-events-none`}
      >
        {/* Name and identity */}
        <div
          className={`bg-black/60 backdrop-blur-md ${isCompact ? "px-1.5 py-0.5 rounded-md gap-1" : isMedium ? "px-2 py-1 rounded-lg gap-1.5" : "px-3 py-1.5 rounded-xl gap-2"} border border-white/5 flex items-center pointer-events-auto`}
        >
          <span
            className={`${isCompact ? "text-[9px]" : isMedium ? "text-[10px]" : "text-xs"} font-semibold text-md-on-surface truncate ${isCompact ? "max-w-[60px]" : isMedium ? "max-w-[100px]" : ""}`}
          >
            {participant.name || participant.identity}
            {isLocal && !isCompact && (
              <span className="text-md-primary ml-1 text-[10px] font-bold uppercase">(You)</span>
            )}
          </span>
          {!isCompact && renderConnectionQuality()}
        </div>

        {/* Hand Raised, Pin, and Fullscreen overlay */}
        <div className={`flex ${isCompact ? "gap-1" : "gap-2"} items-center pointer-events-auto`}>
          {/* Fullscreen button */}
          {!isCompact && (
            <button
              onClick={toggleFullscreen}
              className={`bg-black/60 hover:bg-black/80 text-md-on-surface/70 hover:text-md-on-surface p-1.5 rounded-lg flex items-center justify-center border border-white/5 transition-[colors,opacity] cursor-pointer ${isFullscreen ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            >
              {isFullscreen ? (
                <Minimize className="w-3.5 h-3.5" />
              ) : (
                <Maximize className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          {pinned && (
            <button
              onClick={onPinToggle}
              className={`bg-md-primary text-md-on-primary ${isCompact ? "p-0.5 rounded" : "p-1.5 rounded-lg"} flex items-center justify-center border border-md-primary-hover hover:bg-md-primary-hover transition-colors cursor-pointer`}
              title="Unpin Participant"
            >
              <Pin className={`${isCompact ? "w-2 h-2" : "w-3.5 h-3.5"} transform rotate-45`} />
            </button>
          )}
          {!pinned && onPinToggle && !isCompact && (
            <button
              onClick={onPinToggle}
              className="bg-black/60 hover:bg-black/80 text-md-on-surface/70 hover:text-md-on-surface p-1.5 rounded-lg opacity-0 group-hover:opacity-100 flex items-center justify-center border border-white/5 transition-[colors,opacity] cursor-pointer"
              title="Pin Participant"
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
          )}
          {isHandRaised && (
            <div
              className={`bg-md-primary text-md-on-primary ${isCompact ? "p-0.5 rounded" : "p-1.5 rounded-lg"} flex items-center justify-center border border-md-primary-hover animate-scale-in`}
            >
              <Hand className={`${isCompact ? "w-2 h-2" : "w-3.5 h-3.5"}`} />
            </div>
          )}
        </div>
      </div>

      {/* Bottom status indicators */}
      <div
        className={`absolute ${isCompact ? "bottom-1.5 right-1.5 gap-1" : isMedium ? "bottom-2 right-2 gap-1.5" : "bottom-4 right-4 gap-2"} flex items-center`}
      >
        <div
          className={`${isCompact ? "p-1 rounded" : isMedium ? "p-1.5 rounded-md" : "p-2 rounded-full"} backdrop-blur-md border transition-colors duration-150 ${
            audioMuted
              ? "bg-md-error-container border-md-error/40 text-md-on-error-container"
              : "bg-black/60 border-white/5 text-md-on-surface"
          }`}
        >
          {audioMuted ? (
            <MicOff
              className={`${isCompact ? "w-2 h-2" : isMedium ? "w-2.5 h-2.5" : "w-3.5 h-3.5"} animate-pop-in`}
            />
          ) : (
            <Mic
              className={`${isCompact ? "w-2 h-2" : isMedium ? "w-2.5 h-2.5" : "w-3.5 h-3.5"} animate-pop-in`}
            />
          )}
        </div>
        {videoMuted && (
          <div
            className={`${isCompact ? "p-1 rounded" : isMedium ? "p-1.5 rounded-md" : "p-2 rounded-full"} backdrop-blur-md border bg-md-error-container border-md-error/40 text-md-on-error-container animate-pop-in`}
          >
            <VideoOff
              className={`${isCompact ? "w-2 h-2" : isMedium ? "w-2.5 h-2.5" : "w-3.5 h-3.5"}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Tiles re-render only when their own props change. `onPinToggle` is a new
 * closure on every layout render (it only captures this participant's
 * identity) and `updateKey` changes on any room event, so both are ignored;
 * participant-level changes arrive through the tile's own event listeners.
 */
function sameTileProps(prev: ParticipantTileProps, next: ParticipantTileProps) {
  return (
    prev.participant === next.participant &&
    prev.isLocal === next.isLocal &&
    prev.className === next.className &&
    prev.isSpeaker === next.isSpeaker &&
    prev.isVirtual === next.isVirtual &&
    prev.pinned === next.pinned &&
    prev.tileWidth === next.tileWidth &&
    prev.tileHeight === next.tileHeight
  );
}

export default memo(ParticipantTile, sameTileProps);
