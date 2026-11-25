"use client";

import React, { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { useLocalMedia } from "@/hooks/media-server/useLocalMedia";
import { useMeetingStore } from "@/store/useMeetingStore";
import { toast } from "sonner";
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  User,
  ArrowRight,
  ChevronDown,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { getAvatarUrl } from "@/lib/avatar";
import { primeAudioPlayback } from "@/lib/audio-unlock";
import { checkBrowserCompatibility } from "@/lib/browser-compat";

interface PreJoinScreenProps {
  roomId: string;
  onJoin: (username: string) => void;
  userName?: string;
  allowNameEdit?: boolean; // For meet type: always allow name editing
  /** Main button text. Defaults to "Step into the room". */
  submitLabel?: string;
  /** Line under the main button. */
  submitHint?: string;
  /** Shows a spinner and blocks the button while the host starts the room. */
  isSubmitting?: boolean;
}

export default function PreJoinScreen({
  roomId,
  onJoin,
  userName,
  allowNameEdit,
  submitLabel = "Step into the room",
  submitHint = "Others will see you the moment you enter",
  isSubmitting = false,
}: PreJoinScreenProps) {
  const { setUsername, audioEnabled, videoEnabled, audioDeviceId, videoDeviceId } =
    useMeetingStore();

  const {
    videoTrack,
    videoDevices,
    audioDevices,
    isCameraPermissionDenied,
    isMicPermissionDenied,
    startPreview,
    stopPreview,
    toggleCamera,
    toggleMicrophone,
    selectCamera,
    selectMicrophone,
  } = useLocalMedia();

  const [inputName, setInputName] = useState(userName || "");
  const [isVideoReady, setIsVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Derive loading state: video enabled but not yet rendering frames
  const isVideoLoading = videoEnabled && (!videoTrack || !isVideoReady);

  // Sync userName prop changes to local inputName state
  useEffect(() => {
    let active = true;
    if (userName) {
      Promise.resolve().then(() => {
        if (active) setInputName(userName);
      });
    }
    return () => {
      active = false;
    };
  }, [userName]);

  // Initialize media previews
  useEffect(() => {
    startPreview();
    return () => {
      stopPreview();
    };
  }, [startPreview, stopPreview]);

  // Attach local video track
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !videoTrack) return;

    videoTrack.attach(el);
    return () => {
      videoTrack.detach(el);
    };
  }, [videoTrack]);

  const handleVideoLoaded = useCallback(() => {
    setIsVideoReady(true);
  }, []);

  const handleToggleCamera = useCallback(() => {
    if (!videoEnabled) {
      setIsVideoReady(false);
    }
    toggleCamera();
  }, [videoEnabled, toggleCamera]);

  // Show toasts on permission failures
  useEffect(() => {
    if (isCameraPermissionDenied) {
      toast.warning("Camera access denied. Video will be unavailable.", {
        id: "cam-perm-warning",
      });
    }
  }, [isCameraPermissionDenied]);

  useEffect(() => {
    if (isMicPermissionDenied) {
      toast.warning("Microphone access denied. Audio will be unavailable.", {
        id: "mic-perm-warning",
      });
    }
  }, [isMicPermissionDenied]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!inputName.trim()) {
      toast.error("Please enter your name");
      return;
    }
    // Inside the Join gesture: unlock remote audio for iOS before connecting.
    primeAudioPlayback();
    setUsername(inputName.trim());
    onJoin(inputName.trim());
  };

  const avatarSeed = (inputName || userName || "You").trim();

  // Check browser compatibility on mount
  const browserCheck = useMemo(() => checkBrowserCompatibility(), []);

  // Show unsupported browser screen
  if (!browserCheck.supported) {
    return (
      <div className="min-h-screen bg-md-surface flex flex-col justify-center items-center p-6 animate-fade-in">
        <div className="flex flex-col items-center text-center max-w-md">
          <div className="w-[104px] h-[104px] rounded-full flex items-center justify-center mb-10 bg-md-error-container text-md-on-error-container">
            <AlertTriangle className="w-11 h-11" />
          </div>

          <p className="mb-5 text-[11px] font-semibold uppercase tracking-[0.28em] text-md-error">
            Browser not supported
          </p>

          <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight text-md-on-surface mb-5 text-balance">
            Update your browser
          </h1>

          <p className="text-lg text-md-on-surface-variant leading-relaxed mb-8 max-w-sm text-balance">
            {browserCheck.reason}
          </p>

          <div className="flex flex-col gap-3 w-full max-w-xs">
            <a
              href="https://www.google.com/chrome/"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-press inline-flex w-full items-center justify-center gap-2.5 bg-md-primary hover:bg-md-primary-hover text-md-on-primary px-8 py-4 rounded-md-full text-lg font-medium"
            >
              Download Chrome
            </a>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-press md-state-layer inline-flex items-center justify-center rounded-md-full border border-md-outline px-7 py-3 text-sm font-medium text-md-primary"
            >
              Refresh page
            </button>
          </div>
        </div>
      </div>
    );
  }

  const selectClass =
    "w-full appearance-none rounded-md-md bg-md-surface-container border border-md-outline-variant " +
    "px-4 py-3 pr-10 text-sm text-md-on-surface outline-none transition-colors " +
    "focus:border-md-primary disabled:opacity-50";

  return (
    <div className="prejoin-container relative min-h-screen bg-md-surface px-6 py-10 md:px-12 md:py-14 flex flex-col justify-center items-center animate-fade-in">
      <div className="w-full max-w-lg mx-auto">
        {/* Room identifier */}
        <div className="prejoin-room-label flex items-center gap-2.5 mb-10">
          <span className="w-1.5 h-1.5 rounded-full bg-md-primary" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-md-on-surface-variant">
            Room
          </span>
          <span className="text-md-outline">·</span>
          <span className="font-mono text-[13px] font-medium uppercase tracking-[0.12em] text-md-on-surface">
            {roomId}
          </span>
        </div>
        <div className="prejoin-grid grid grid-cols-1 lg:grid-cols-1 gap-10 lg:gap-16 items-start">
          {/* ---------- Left: preview + device pickers ---------- */}
          <div className="prejoin-preview-section flex flex-col gap-6">
            <div className="prejoin-video-container relative w-full aspect-video rounded-md-lg bg-md-surface-container-low border border-md-outline-variant overflow-hidden flex items-center justify-center">
              {videoEnabled && videoTrack ? (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedData={handleVideoLoaded}
                  className={`w-full h-full object-cover transform -scale-x-100 transition-opacity duration-200 ${
                    isVideoLoading ? "opacity-0" : "opacity-100"
                  }`}
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <img
                    src={getAvatarUrl(avatarSeed, undefined)}
                    alt="Your avatar"
                    className="prejoin-avatar w-[128px] h-[128px] rounded-full bg-md-surface-container"
                  />
                </div>
              )}

              {/* Camera loading overlay */}
              {videoEnabled && isVideoLoading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-md-surface-container-low/80 backdrop-blur-sm z-10 transition-opacity">
                  <Loader2 className="prejoin-loading-spinner w-8 h-8 text-md-primary animate-spin mb-3" />
                  <span className="prejoin-loading-text text-xs text-md-on-surface-variant font-medium">
                    Starting camera...
                  </span>
                </div>
              )}

              {/* Live mic chip */}
              {audioEnabled && (
                <div className="prejoin-live-chip absolute top-4 left-4 flex items-center gap-2 rounded-md-full bg-md-surface-container border border-md-outline-variant px-3 py-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-md-primary" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-md-on-surface-variant">
                    Live mic
                  </span>
                </div>
              )}

              {/* Media toggles */}
              <div className="prejoin-toggle-bar absolute bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleMicrophone}
                  className={`prejoin-toggle-btn control-btn w-12 h-12 rounded-full flex items-center justify-center border ${
                    audioEnabled
                      ? "bg-md-surface-container border-md-outline-variant text-md-on-surface hover:bg-md-surface-container-high"
                      : "bg-md-error-container border-transparent text-md-on-error-container"
                  }`}
                  title={audioEnabled ? "Mute microphone" : "Unmute microphone"}
                >
                  {audioEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
                </button>

                <button
                  type="button"
                  onClick={handleToggleCamera}
                  disabled={isVideoLoading}
                  className={`prejoin-toggle-btn control-btn w-12 h-12 rounded-full flex items-center justify-center border transition-opacity ${
                    videoEnabled
                      ? "bg-md-surface-container border-md-outline-variant text-md-on-surface hover:bg-md-surface-container-high"
                      : "bg-md-error-container border-transparent text-md-on-error-container"
                  } ${isVideoLoading ? "opacity-60 cursor-not-allowed" : ""}`}
                  title={videoEnabled ? "Turn off camera" : "Turn on camera"}
                >
                  {isVideoLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : videoEnabled ? (
                    <Video className="w-5 h-5" />
                  ) : (
                    <VideoOff className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>
            {/* Device pickers */}
            <div className="prejoin-device-pickers grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="prejoin-device-picker flex flex-col gap-2">
                <label className="prejoin-device-label text-[11px] font-semibold uppercase tracking-[0.16em] text-md-on-surface-variant">
                  Camera
                </label>
                <div className="relative">
                  <select
                    value={videoDeviceId}
                    onChange={(e) => selectCamera(e.target.value)}
                    disabled={!videoEnabled}
                    className={`prejoin-device-select ${selectClass}`}
                  >
                    {videoDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Camera ${d.deviceId.substring(0, 4)}`}
                      </option>
                    ))}
                    {videoDevices.length === 0 && <option>No cameras found</option>}
                  </select>
                  <ChevronDown className="prejoin-device-icon pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-md-on-surface-variant" />
                </div>
              </div>

              <div className="prejoin-device-picker flex flex-col gap-2">
                <label className="prejoin-device-label text-[11px] font-semibold uppercase tracking-[0.16em] text-md-on-surface-variant">
                  Microphone
                </label>
                <div className="relative">
                  <select
                    value={audioDeviceId}
                    onChange={(e) => selectMicrophone(e.target.value)}
                    disabled={!audioEnabled}
                    className={`prejoin-device-select ${selectClass}`}
                  >
                    {audioDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Microphone ${d.deviceId.substring(0, 4)}`}
                      </option>
                    ))}
                    {audioDevices.length === 0 && <option>No microphones found</option>}
                  </select>
                  <ChevronDown className="prejoin-device-icon pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-md-on-surface-variant" />
                </div>
              </div>
            </div>
            {/* Start Button */}
            <div className="prejoin-form-section flex flex-col lg:pt-2">
              <form onSubmit={handleSubmit} className="prejoin-form flex flex-col gap-6">
                <div className="prejoin-name-field flex flex-col gap-2">
                  <label className="prejoin-name-label text-[11px] font-semibold uppercase tracking-[0.16em] text-md-on-surface-variant">
                    Your display name
                  </label>
                  <div className="prejoin-name-input-wrapper relative">
                    <span className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                      <User className="h-[18px] w-[18px] text-md-on-surface-variant" />
                    </span>
                    <input
                      type="text"
                      placeholder="Enter your name"
                      value={inputName}
                      onChange={(e) => setInputName(e.target.value)}
                      disabled={!!userName && !allowNameEdit}
                      readOnly={!!userName && !allowNameEdit}
                      className={`prejoin-name-input w-full rounded-md-md bg-md-surface-container border border-md-outline-variant pl-12 pr-4 py-4 text-base text-md-on-surface outline-none transition-colors focus:border-md-primary ${
                        userName && !allowNameEdit
                          ? "opacity-60 cursor-not-allowed select-none"
                          : ""
                      }`}
                    />
                  </div>
                </div>

                <div className="prejoin-submit-section flex flex-col items-center gap-3">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    aria-busy={isSubmitting}
                    className="prejoin-submit-btn btn-press group w-full flex items-center justify-center gap-2.5 rounded-md-full bg-md-primary hover:bg-md-primary-hover text-md-on-primary py-4 px-8 text-lg font-medium disabled:opacity-60 disabled:pointer-events-none"
                  >
                    {isSubmitting && <Loader2 className="w-5 h-5 animate-spin" />}
                    <span>{submitLabel}</span>
                    {!isSubmitting && (
                      <ArrowRight className="w-5 h-5 transition-transform duration-200 group-hover:translate-x-1" />
                    )}
                  </button>
                  <p className="prejoin-hint text-sm text-md-on-surface-variant">{submitHint}</p>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
