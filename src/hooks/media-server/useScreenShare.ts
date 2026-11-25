import { useState, useCallback, useEffect, useRef } from "react";
import {
  Room,
  RoomEvent,
  LocalTrackPublication,
  LocalVideoTrack,
  Track,
  ConnectionState,
} from "livekit-client";
import { useMeetingStore } from "@/store/useMeetingStore";
import { toast } from "sonner";
import { toAppError } from "@/types/error-types";
import { canParticipantShareScreen } from "@/components/meet/participant-permissions";
import { watchScreenShareMotion } from "./screen-share-motion";

export function useScreenShare(room: Room | null) {
  const { isScreenSharing, toggleScreenShare } = useMeetingStore();
  const [screenSharePublication, setScreenSharePublication] =
    useState<LocalTrackPublication | null>(null);
  const stopMotionWatchRef = useRef<(() => void) | null>(null);
  const stopMotionWatch = useCallback(() => {
    stopMotionWatchRef.current?.();
    stopMotionWatchRef.current = null;
  }, []);
  // Mirrors the token grant: webinar attendees cannot publish anything.
  const canShare = !room || canParticipantShareScreen(room.localParticipant);

  const startScreenShare = useCallback(async () => {
    if (!room) return;
    if (!canParticipantShareScreen(room.localParticipant)) {
      toast.info("Screen sharing is not allowed without host permission in this meeting.");
      return;
    }
    try {
      // Use createScreenTracks for proper audio support (per LiveKit docs)
      const tracks = await room.localParticipant.createScreenTracks({
        audio: true,
        // Request system audio for Chrome 105+
        systemAudio: "include",
        // Include current tab option for easier audio sharing
        selfBrowserSurface: "include",
        surfaceSwitching: "include",
        // Start sharp (slides, code, websites); the motion watcher switches to
        // smooth playback when a video plays.
        contentHint: "detail",
        // Up to 2560 px (Retina/4K screens were squeezed to 1080p and text got
        // soft). Browsers never upscale screen capture, so smaller screens are
        // sent at their own size.
        resolution: { width: 2560, height: 1600, frameRate: 30 },
      });

      // Publish all tracks (video and audio if user selected "Share tab audio")
      let videoPub: LocalTrackPublication | undefined;
      for (const track of tracks) {
        // The room default (maintain-framerate) is for cameras. A screen keeps
        // its resolution under pressure so text stays readable.
        const pub = await room.localParticipant.publishTrack(
          track,
          track.kind === Track.Kind.Video
            ? { degradationPreference: "maintain-resolution" }
            : undefined,
        );
        if (track.kind === Track.Kind.Video) {
          videoPub = pub;
          if (track instanceof LocalVideoTrack) {
            stopMotionWatch();
            stopMotionWatchRef.current = watchScreenShareMotion(track);
          }
        }
      }

      setScreenSharePublication(videoPub || null);
      toggleScreenShare(true);

      const hasAudio = tracks.some((t) => t.kind === Track.Kind.Audio);
      if (hasAudio) {
        toast.success("Screen sharing started with audio");
      } else {
        toast.info(
          "Screen sharing started. To share audio, select a Browser Tab and check 'Share tab audio'",
        );
      }
    } catch (unknownErr) {
      const err = toAppError(unknownErr);
      toggleScreenShare(false);
      toast.error("Could not start screen sharing: " + (err.message || "Permission denied"));
    }
  }, [room, toggleScreenShare, stopMotionWatch]);

  const stopScreenShare = useCallback(async () => {
    if (!room) return;
    try {
      stopMotionWatch();
      await room.localParticipant.setScreenShareEnabled(false);
      setScreenSharePublication(null);
      toggleScreenShare(false);
      toast.success("Screen sharing stopped");
    } catch (unknownErr) {
      const err = toAppError(unknownErr);
      toast.error("Failed to stop screen sharing");
    }
  }, [room, toggleScreenShare, stopMotionWatch]);

  const handleToggle = useCallback(async () => {
    if (isScreenSharing) {
      await stopScreenShare();
    } else {
      await startScreenShare();
    }
  }, [isScreenSharing, startScreenShare, stopScreenShare]);

  // Handle when screen sharing ends from browser control (e.g. Chrome's "Stop sharing" button),
  // or because the connection was lost. After an automatic rejoin the browser needs a click
  // to capture the screen again, so offer a button for it.
  const interruptedRef = useRef(false);
  useEffect(() => {
    if (!room) return;

    const handleLocalTrackUnpublished = (publication: LocalTrackPublication) => {
      if (publication.trackName === "screen_share" || publication.source === "screen_share") {
        stopMotionWatch();
        setScreenSharePublication(null);
        toggleScreenShare(false);
        // A lost connection unpublishes every track and then emits Disconnected
        // in the same call, so the room state tells the two cases apart here.
        setTimeout(() => {
          if (room.state !== ConnectionState.Connected) interruptedRef.current = true;
          else toast.info("Screen sharing stopped from browser");
        }, 0);
      }
    };
    const handleConnected = () => {
      if (!interruptedRef.current) return;
      interruptedRef.current = false;
      if (!canParticipantShareScreen(room.localParticipant)) return;
      toast.info("Your screen share stopped when the connection dropped.", {
        id: "screen-share-resume",
        duration: Infinity,
        action: { label: "Share screen again", onClick: () => void startScreenShare() },
      });
    };

    room.localParticipant.on(RoomEvent.LocalTrackUnpublished, handleLocalTrackUnpublished);
    room.on(RoomEvent.Connected, handleConnected);

    return () => {
      room.localParticipant.off(RoomEvent.LocalTrackUnpublished, handleLocalTrackUnpublished);
      room.off(RoomEvent.Connected, handleConnected);
    };
  }, [room, toggleScreenShare, startScreenShare, stopMotionWatch]);

  useEffect(() => stopMotionWatch, [stopMotionWatch]);

  return {
    isScreenSharing,
    toggleScreenShare: handleToggle,
    screenSharePublication,
    canShare,
  };
}
