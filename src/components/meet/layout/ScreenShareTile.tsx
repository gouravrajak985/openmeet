import React, { useEffect, useRef, useState, useCallback } from "react";
import { Track } from "livekit-client";
import { Maximize, Minimize, Volume2, VolumeX, PictureInPicture2 } from "lucide-react";
import { getAvatarUrl } from "@/lib/avatar";

interface ScreenShareTileProps {
  track: Track;
  audioTrack?: Track; // Screen share audio track
  presenterName: string;
  presenterIdentity?: string;
  presenterVideoTrack?: Track | null;
}

export const ScreenShareTile: React.FC<ScreenShareTileProps> = ({
  track,
  audioTrack,
  presenterName,
  presenterIdentity,
  presenterVideoTrack,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const presenterVideoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMuted, setIsMuted] = useState(false); // Start unmuted for audio
  const [isPiP, setIsPiP] = useState(false);
  const [isPresenterVideoLive, setIsPresenterVideoLive] = useState(false);

  // Derive hasAudio from prop instead of state
  const hasAudio = !!audioTrack;

  // Attach video track
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    track.attach(el);

    return () => {
      track.detach(el);
    };
  }, [track]);

  // Attach screen share audio track (separate from video)
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !audioTrack) return;

    audioTrack.attach(el);

    return () => {
      audioTrack.detach(el);
    };
  }, [audioTrack]);

  // Attach presenter's video track for PiP overlay
  // Re-run when entering fullscreen since the element only exists in fullscreen mode
  useEffect(() => {
    const el = presenterVideoRef.current;
    if (!el || !presenterVideoTrack) {
      setIsPresenterVideoLive(false);
      return;
    }

    const handleLive = () => setIsPresenterVideoLive(true);
    const handleDead = () => setIsPresenterVideoLive(false);

    el.addEventListener("loadeddata", handleLive);
    el.addEventListener("playing", handleLive);
    el.addEventListener("emptied", handleDead);

    presenterVideoTrack.attach(el);

    // Check if already has frames
    const raf = requestAnimationFrame(() => {
      if (el.readyState >= 2) setIsPresenterVideoLive(true);
    });

    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("loadeddata", handleLive);
      el.removeEventListener("playing", handleLive);
      el.removeEventListener("emptied", handleDead);
      presenterVideoTrack.detach(el);
      setIsPresenterVideoLive(false);
    };
  }, [presenterVideoTrack, isFullscreen]);

  // Fullscreen toggle - fullscreens the container so watermark stays visible
  const toggleFullscreen = useCallback(async () => {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {}
  }, []);

  // Listen for fullscreen changes
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  // Toggle mute (controls both video and separate audio track)
  const toggleMute = useCallback(() => {
    const newMuted = !isMuted;
    if (videoRef.current) {
      videoRef.current.muted = newMuted;
    }
    if (audioRef.current) {
      audioRef.current.muted = newMuted;
    }
    setIsMuted(newMuted);
  }, [isMuted]);

  // Toggle Picture-in-Picture
  const togglePiP = useCallback(async () => {
    if (!videoRef.current) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setIsPiP(false);
      } else if (document.pictureInPictureEnabled) {
        await videoRef.current.requestPictureInPicture();
        setIsPiP(true);
      }
    } catch (err) {}
  }, []);

  // Listen for PiP changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const handlePiPChange = () => {
      setIsPiP(document.pictureInPictureElement === video);
    };
    video.addEventListener("enterpictureinpicture", handlePiPChange);
    video.addEventListener("leavepictureinpicture", handlePiPChange);
    return () => {
      video.removeEventListener("enterpictureinpicture", handlePiPChange);
      video.removeEventListener("leavepictureinpicture", handlePiPChange);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`group w-full h-full bg-black relative flex items-center justify-center border border-md-outline-variant overflow-hidden ${isFullscreen ? "rounded-none" : "rounded-2xl"}`}
    >
      {/* Video element - no native controls */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isMuted}
        className="w-full h-full object-contain"
      />

      {/* Separate audio element for screen share audio track */}
      <audio ref={audioRef} autoPlay muted={isMuted} className="hidden" />

      {/* White watermark - stays visible in fullscreen */}
      <div className="absolute top-4 left-4 bg-black/50 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 text-xs text-white z-20 font-semibold tracking-wide pointer-events-none">
        {presenterName}&apos;s screen
      </div>

      {/* Presenter video PiP - bottom-right during fullscreen, like the recording. Small on phones so the shared content stays visible. */}
      {isFullscreen && (
        <div className="absolute bottom-12 right-2 w-[clamp(6rem,18vmin,12rem)] aspect-video rounded-lg [@media(min-width:640px)_and_(min-height:500px)]:bottom-20 [@media(min-width:640px)_and_(min-height:500px)]:right-4 [@media(min-width:640px)_and_(min-height:500px)]:rounded-xl overflow-hidden border border-white/20 [@media(min-width:640px)_and_(min-height:500px)]:border-2 shadow-2xl z-30 bg-md-surface-container">
          {/* Video element - always rendered to allow attachment */}
          <video
            ref={presenterVideoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${isPresenterVideoLive ? "" : "hidden"}`}
          />
          {/* Avatar fallback when video not live */}
          {!isPresenterVideoLive && (
            <div className="w-full h-full flex items-center justify-center bg-md-surface-container">
              <img
                src={getAvatarUrl(presenterName, presenterIdentity)}
                alt={presenterName}
                className="w-8 h-8 [@media(min-width:640px)_and_(min-height:500px)]:w-16 [@media(min-width:640px)_and_(min-height:500px)]:h-16 rounded-full"
              />
            </div>
          )}
          <div className="hidden [@media(min-width:640px)_and_(min-height:500px)]:block absolute bottom-2 left-2 bg-black/60 backdrop-blur-sm px-2 py-0.5 rounded-md text-[10px] text-white font-medium">
            {presenterName}
          </div>
        </div>
      )}

      {/* Custom controls bar - always visible */}
      <div className="screenshare-controls absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-2 sm:px-4 py-2 sm:py-3 z-20">
        <div className="flex items-center justify-end">
          {/* Controls */}
          <div className="flex items-center gap-1 sm:gap-2">
            {/* Volume */}
            <button
              onClick={toggleMute}
              className={`p-1.5 sm:p-2 rounded-lg hover:bg-white/20 text-white transition-colors cursor-pointer ${!hasAudio ? "opacity-50" : ""}`}
              title={hasAudio ? (isMuted ? "Unmute" : "Mute") : "No audio shared"}
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </button>

            {/* Picture-in-Picture */}
            {document.pictureInPictureEnabled && (
              <button
                onClick={togglePiP}
                className={`p-1.5 sm:p-2 rounded-lg hover:bg-white/20 text-white transition-colors cursor-pointer ${isPiP ? "bg-white/30" : ""}`}
                title={isPiP ? "Exit Picture-in-Picture" : "Picture-in-Picture"}
              >
                <PictureInPicture2 className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            )}

            {/* Fullscreen */}
            <button
              onClick={toggleFullscreen}
              className="p-1.5 sm:p-2 rounded-lg hover:bg-white/20 text-white transition-colors cursor-pointer"
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            >
              {isFullscreen ? (
                <Minimize className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <Maximize className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default React.memo(ScreenShareTile);
