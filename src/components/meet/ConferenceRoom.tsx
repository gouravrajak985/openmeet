"use client";

import { useState, useEffect } from "react";
import { Room, ConnectionState, Track } from "livekit-client";
import { useParticipants } from "@/hooks/media-server/useParticipants";
import { useScreenShare } from "@/hooks/media-server/useScreenShare";
import { useBrandName } from "./brand-screen";
import { useChat } from "@/hooks/media-server/useChat";
import { useMeetingStore } from "@/store/useMeetingStore";
import ReactionControls from "./ReactionControls";
import ReactionOverlay, { useReactionDisplay } from "./ReactionOverlay";
import dynamic from "next/dynamic";
// Side panels load on first open, keeping them out of the meeting page's
// initial JavaScript.
const ChatPanel = dynamic(() => import("./ChatPanel"), { ssr: false });
const ParticipantsPanel = dynamic(() => import("./ParticipantsPanel"), { ssr: false });
const SettingsPanel = dynamic(() => import("./SettingsPanel"), { ssr: false });
import LeaveConfirmModal from "./LeaveConfirmModal";
import { toast } from "sonner";
import { useModerationEvents } from "@/hooks/media-server/useModerationEvents";
import { useTranscribe } from "@/hooks/media-server/useTranscribe";
import CaptionOverlay from "./CaptionOverlay";
import MicVisualizer from "./MicVisualizer";
import RemoteParticipantAudio from "./RemoteParticipantAudio";
import AudioPlaybackPrompt from "./AudioPlaybackPrompt";
import { emitEmbedEvent } from "./embed-bridge";
import {
  canParticipantUseMicrophone,
  canParticipantUseCamera,
  isPanelParticipant,
  canParticipantShareScreen,
  isCoHostOrAbove,
} from "./participant-permissions";

import {
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  Monitor,
  MonitorOff,
  Hand,
  MessageSquare,
  Users,
  LayoutGrid,
  Circle,
  Square,
  X,
} from "lucide-react";
import LayoutManager from "./layout/LayoutManager";

interface ConferenceRoomProps {
  room: Room;
}

export default function ConferenceRoom({ room }: ConferenceRoomProps) {
  const {
    roomId,
    token,
    audioEnabled,
    videoEnabled,
    toggleCamera,
    toggleMicrophone,
    activeSidebar,
    toggleSidebar,
    unreadChatCount,
    meetDetails,
  } = useMeetingStore();
  {
    /* Use Participants hook */
  }
  const { localParticipant, remoteParticipants, activeSpeaker, updateKey } = useParticipants(room);
  {
    /* Use ScreenShare hook */
  }
  // Room metadata first (set by the server); the meeting details are the
  // fallback for a room that was re-created without it.
  const roomBrandName = useBrandName(room);
  const meetBrandName = useMeetingStore((state) => state.meetDetails?.brandName ?? null);
  const brandName = roomBrandName ?? meetBrandName;
  const { isScreenSharing, toggleScreenShare } = useScreenShare(room);
  {
    /* Use Chat hook */
  }
  const { reactions, showReaction } = useReactionDisplay();
  const { raiseHand, isHandRaised, sendReaction } = useChat(room, showReaction);
  // Other people's raised hands, for the hosts' counter (replaces toasts).
  const raisedHandCount = useMeetingStore(
    (state) => state.raisedHands.filter((id) => id !== room.localParticipant.identity).length,
  );
  {
    /* Initialize and run the auto-transcription / live captions hook */
  }
  useTranscribe(room);
  useModerationEvents(room);
  {
    /* States */
  }
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isRecordingLoading, setIsRecordingLoading] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Compact view mode based on viewport dimensions (width < 750 OR height < 550)
  const [isCompactView, setIsCompactView] = useState(false);
  // Side panels sit beside the stage on wide screens, slide over the stage as a drawer on
  // tablets (keeping the header and toolbar usable), and take the whole screen on phones.
  const [panelMode, setPanelMode] = useState<"inline" | "drawer" | "full">("inline");

  // Track viewport dimensions for compact mode
  useEffect(() => {
    const checkCompactMode = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      // Compact mode if width < 750 OR height < 550
      const shouldBeCompact = width < 750 || height < 550;
      setIsCompactView(shouldBeCompact);
      setPanelMode(width < 640 ? "full" : width < 1024 ? "drawer" : "inline");
      // Close menu when switching out of compact view
      if (!shouldBeCompact) setMobileMenuOpen(false);
    };

    checkCompactMode();
    window.addEventListener("resize", checkCompactMode);
    return () => window.removeEventListener("resize", checkCompactMode);
  }, []);

  // Keeps the sidebar mounted briefly after close so it can slide out.
  const [renderedSidebar, setRenderedSidebar] = useState<typeof activeSidebar>(null);
  const isPanelClosing = !activeSidebar && !!renderedSidebar;

  // Role comes from the token metadata, never from "is this me"
  const isAdmin = isCoHostOrAbove(room.localParticipant);
  const reactionsEnabled = useMeetingStore((state) => state.reactionsEnabled);
  const reactionsOffByHost = !reactionsEnabled && !isAdmin;

  // The meeting room fills the viewport: lock page scroll while it's open.
  useEffect(() => {
    document.documentElement.classList.add("room-locked");
    return () => document.documentElement.classList.remove("room-locked");
  }, []);

  useEffect(() => {
    if (activeSidebar) {
      // One-frame defer keeps the entrance animation reliable and avoids
      // synchronous setState inside the effect.
      const raf = requestAnimationFrame(() => setRenderedSidebar(activeSidebar));
      return () => cancelAnimationFrame(raf);
    }
    if (!renderedSidebar) return;
    const timer = setTimeout(() => setRenderedSidebar(null), 240);
    return () => clearTimeout(timer);
  }, [activeSidebar, renderedSidebar]);

  // Check recording status on mount (hosts and co-hosts)
  useEffect(() => {
    if (!isAdmin || !roomId || !token) return;
    const checkRecordingStatus = async () => {
      try {
        const res = await fetch(`/api/server/${roomId}/recording`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          setIsRecording(data.data?.isRecording || false);
        }
      } catch {
        // Ignore errors on initial check
      }
    };
    checkRecordingStatus();
  }, [isAdmin, roomId, token]);

  const toggleRecording = async () => {
    if (isRecordingLoading) return;
    setIsRecordingLoading(true);
    try {
      if (isRecording) {
        const res = await fetch(`/api/server/${roomId}/recording`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          setIsRecording(false);
          toast.success("Recording stopped");
        } else {
          const data = await res.json();
          toast.error(data.message || "Failed to stop recording");
        }
      } else {
        const res = await fetch(`/api/server/${roomId}/recording`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          setIsRecording(true);
          toast.success("Recording started");
        } else {
          const data = await res.json();
          toast.error(data.message || "Failed to start recording");
        }
      }
    } catch {
      toast.error("Error toggling recording");
    } finally {
      setIsRecordingLoading(false);
    }
  };

  // Each media source has its own grant. Speaking does not require panel membership.
  const canUseMicrophone = canParticipantUseMicrophone(room.localParticipant);
  const canUseCamera = canParticipantUseCamera(room.localParticipant);
  const canShareScreen = canParticipantShareScreen(room.localParticipant);
  const isWebinar = meetDetails?.type === "webinar";
  // Everyone in a meeting can see who's there (read-only unless host/co-host);
  // webinar audiences stay private.
  const canSeePeople = isAdmin || !isWebinar;
  const isViewOnly = !canUseMicrophone && !canUseCamera && !canShareScreen;
  // Webinar attendees can't publish at all, so their toolbar drops the media buttons entirely.
  const hideMediaControls = isWebinar && isViewOnly;

  // Shown once as a toast so it never covers the stage.
  useEffect(() => {
    if (!isViewOnly) return;
    toast.info("You're attending as a viewer", {
      id: "viewer-notice",
      description: "Microphone, camera and screen share need host permission.",
      duration: 6000,
    });
  }, [isViewOnly]);
  const noPublishReason = isWebinar
    ? "Not allowed without host permission in this webinar"
    : "Not allowed without host permission";

  // Only hosts, co-hosts, and panelists have webinar tiles.
  const stageParticipants = isWebinar
    ? remoteParticipants.filter(isPanelParticipant)
    : remoteParticipants;
  const stageLocalParticipant =
    isWebinar && !isPanelParticipant(localParticipant) ? null : localParticipant;
  // Every remote microphone is played here, independent of the video layout:
  // tiles may not exist for a speaker (spotlight shows one tile, content-first
  // only screen shares, webinar audience has no tiles), and a speaker must
  // still be heard. Tiles do not play audio, so nobody is heard twice.
  const remoteAudio = remoteParticipants.map((participant) => (
    <RemoteParticipantAudio key={participant.identity} participant={participant} />
  ));
  {
    /*Handle LeaveConfirm*/
  }
  const handleLeaveConfirm = () => {
    // MeetingPageClient shows the "You left" page (with Rejoin) and the embed
    // bridge reports 'left' via its connection watcher.
    useMeetingStore.getState().setExitReason("left");
    room.disconnect();
  };
  {
    /*Handle EndMeeting*/
  }
  const handleEndMeeting = async () => {
    if (confirm("Are you sure you want to end the meeting for everyone?")) {
      try {
        const res = await fetch(`/api/server/${roomId}/end`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ roomId, token }),
        });

        if (res.ok) {
          // Shows the "Meeting ended" page instead of navigating away.
          useMeetingStore.getState().setExitReason("ended");
          room.disconnect();
          emitEmbedEvent("meeting-ended", { roomId });
        } else {
          toast.error("Failed to end meeting");
        }
      } catch (err) {
        toast.error("Error ending meeting");
      }
    }
  };

  return (
    <div className="h-dvh w-full flex flex-col justify-between bg-md-surface text-md-on-surface overflow-hidden relative font-sans animate-screen-in">
      {remoteAudio}
      <AudioPlaybackPrompt room={room} />
      <ReactionOverlay reactions={reactions} />
      <header className="flex-shrink-0 px-4 py-2 sm:px-6 sm:py-4 flex items-center justify-between z-10">
        <div className="flex items-center gap-4">
          <span className="hidden sm:inline text-xs font-semibold text-md-on-surface-variant font-mono tracking-wide">
            {roomId}
          </span>
          {isAdmin && raisedHandCount > 0 && (
            <button
              type="button"
              onClick={() => {
                if (activeSidebar !== "participants") toggleSidebar("participants");
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-md-primary text-md-on-primary text-xs font-bold animate-pop-in cursor-pointer"
              title={`${raisedHandCount} raised ${raisedHandCount === 1 ? "hand" : "hands"}`}
              aria-label={`${raisedHandCount} raised ${raisedHandCount === 1 ? "hand" : "hands"}, show participants`}
            >
              <Hand className="w-3.5 h-3.5 animate-wave" />
              <span>{raisedHandCount}</span>
            </button>
          )}
          {isRecording && (
            <>
              <span className="hidden sm:inline text-md-outline-variant">|</span>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-md-error">
                <Circle className="w-2.5 h-2.5 fill-md-error animate-pulse" />
                <span>REC</span>
              </div>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {/* Desktop/Large view: Show all buttons */}
          <div className={`${isCompactView ? "hidden" : "flex"} items-center gap-2`}>
            {/* Participants Sidebar Toggle */}
            {canSeePeople && (
              <button
                onClick={() => toggleSidebar("participants")}
                className={`control-btn p-3.5 rounded-full border relative ${
                  activeSidebar === "participants"
                    ? "bg-md-secondary-container text-md-on-secondary-container border-transparent"
                    : "bg-transparent border-transparent hover:bg-md-surface-container hover:border-md-outline-variant text-md-on-surface-variant hover:text-md-on-surface"
                }`}
                title="Participants Panel"
              >
                <Users className="w-5 h-5" />
                {raisedHandCount > 0 && activeSidebar !== "participants" && (
                  <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-md-primary border-2 border-md-surface flex items-center justify-center text-[9px] font-extrabold text-md-on-primary animate-scale-in">
                    {raisedHandCount}
                  </span>
                )}
              </button>
            )}

            {/* Chat Sidebar Toggle */}
            <button
              onClick={() => toggleSidebar("chat")}
              className={`control-btn p-3.5 rounded-full border relative ${
                activeSidebar === "chat"
                  ? "bg-md-secondary-container text-md-on-secondary-container border-transparent"
                  : "bg-transparent border-transparent hover:bg-md-surface-container hover:border-md-outline-variant text-md-on-surface-variant hover:text-md-on-surface"
              }`}
              title="Chat Panel"
            >
              <MessageSquare className="w-5 h-5" />
              {unreadChatCount > 0 && activeSidebar !== "chat" && (
                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-md-primary border-2 border-md-surface flex items-center justify-center text-[9px] font-extrabold text-md-on-primary animate-scale-in">
                  {unreadChatCount}
                </span>
              )}
            </button>

            {/* Settings & Layout Sidebar Toggle */}
            <button
              onClick={() => toggleSidebar("settings")}
              className={`control-btn p-3.5 rounded-full border ${
                activeSidebar === "settings"
                  ? "bg-md-secondary-container text-md-on-secondary-container border-transparent"
                  : "bg-transparent border-transparent hover:bg-md-surface-container hover:border-md-outline-variant text-md-on-surface-variant hover:text-md-on-surface"
              }`}
              title="Settings & Layout"
            >
              <LayoutGrid className="w-5 h-5" />
            </button>
          </div>

          {/* Compact view: Show menu icon */}
          <button
            onClick={() => setMobileMenuOpen(true)}
            className={`${isCompactView ? "block" : "hidden"} control-btn p-3.5 rounded-full border bg-transparent border-transparent hover:bg-md-surface-container text-md-on-surface-variant hover:text-md-on-surface relative`}
            title="Menu"
          >
            <LayoutGrid className="w-5 h-5" />
            {unreadChatCount > 0 && activeSidebar !== "chat" && (
              <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-md-primary border-2 border-md-surface flex items-center justify-center text-[9px] font-extrabold text-md-on-primary animate-scale-in">
                {unreadChatCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Compact View Menu Overlay */}
      {mobileMenuOpen && isCompactView && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          {/* Backdrop */}
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
          {/* Menu Panel */}
          <div className="relative w-full max-w-md mx-4 mb-4 bg-md-surface-container rounded-2xl border border-md-outline-variant/40 overflow-hidden animate-slide-up">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-md-outline-variant/40">
              <span className="text-sm font-semibold text-md-on-surface">Menu</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-full hover:bg-md-surface-container-highest text-md-on-surface-variant"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {/* Menu Items */}
            <div className="p-2">
              {canSeePeople && (
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    toggleSidebar("participants");
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-md-surface-container-highest text-md-on-surface"
                >
                  <Users className="w-5 h-5 text-md-on-surface-variant" />
                  <span>Participants</span>
                </button>
              )}
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  toggleSidebar("chat");
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-md-surface-container-highest text-md-on-surface relative"
              >
                <MessageSquare className="w-5 h-5 text-md-on-surface-variant" />
                <span>Chat</span>
                {unreadChatCount > 0 && (
                  <span className="ml-auto px-2 py-0.5 rounded-full bg-md-primary text-[10px] font-bold text-md-on-primary">
                    {unreadChatCount}
                  </span>
                )}
              </button>
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  toggleSidebar("settings");
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-md-surface-container-highest text-md-on-surface"
              >
                <LayoutGrid className="w-5 h-5 text-md-on-surface-variant" />
                <span>Settings & Layout</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative mx-2 sm:mx-4 md:mx-10 gap-4">
        {/* Main Video Area */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
          <LayoutManager
            updateKey={updateKey}
            localParticipant={stageLocalParticipant}
            remoteParticipants={stageParticipants}
            activeSpeaker={activeSpeaker}
            emptyMessage={isWebinar ? "Waiting for the host to start presenting" : undefined}
            brandName={brandName}
            onOverflowClick={canSeePeople ? () => toggleSidebar("participants") : undefined}
          />
          {/* Real-time Captions Overlay */}
          <CaptionOverlay room={room} />
        </div>
        {/* Sidebar panel - inline on large screens, overlay on compact view */}
        {renderedSidebar && (renderedSidebar !== "participants" || canSeePeople) && (
          <>
            {/* Backdrop when the panel floats over the stage. On tablets it only dims the
                stage, so the header and toolbar stay visible and usable. */}
            {panelMode !== "inline" && (
              <div
                className={`${panelMode === "full" ? "fixed" : "absolute rounded-3xl"} inset-0 bg-black/50 z-40 ${isPanelClosing ? "animate-fade-out" : "animate-fade-in"}`}
                onClick={() => toggleSidebar(renderedSidebar)}
              />
            )}
            <div
              key={renderedSidebar}
              className={`
                ${
                  panelMode === "full"
                    ? "fixed inset-0 z-50"
                    : panelMode === "drawer"
                      ? "absolute top-0 right-0 bottom-0 z-50 max-w-[calc(100%-1rem)]"
                      : "h-full relative z-auto"
                }
                ${isPanelClosing ? "panel-slide-out" : "panel-slide-in"}
              `}
            >
              {renderedSidebar === "chat" && (
                <ChatPanel
                  room={room}
                  onClose={() => toggleSidebar("chat")}
                  isFullScreen={panelMode === "full"}
                />
              )}
              {renderedSidebar === "participants" && canSeePeople && (
                <ParticipantsPanel
                  room={room}
                  onClose={() => toggleSidebar("participants")}
                  isFullScreen={panelMode === "full"}
                />
              )}
              {renderedSidebar === "settings" && (
                <SettingsPanel
                  room={room}
                  onClose={() => toggleSidebar("settings")}
                  isAdmin={isAdmin}
                  handleEndMeeting={handleEndMeeting}
                  setShowLeaveModal={setShowLeaveModal}
                  isFullScreen={panelMode === "full"}
                />
              )}
            </div>
          </>
        )}
      </div>

      {/* Controls Bar — M3 toolbar on a tonal surface container */}
      <footer className="flex-shrink-0 py-1 px-2 sm:px-6 flex items-center justify-center z-10 mb-1 sm:mb-4">
        <div className="flex items-center gap-0.5 sm:gap-2 px-1.5 sm:px-3 py-1 sm:py-2 rounded-md-full bg-md-surface-container-high border border-md-outline-variant/40 overflow-x-auto max-w-full">
          <ReactionControls
            sendReaction={sendReaction}
            disabled={
              room.state !== ConnectionState.Connected ||
              room.localParticipant.permissions?.canPublishData === false ||
              reactionsOffByHost
            }
            disabledReason={reactionsOffByHost ? "Turned off by the host" : undefined}
          />
          {/* Raise Hand */}
          <button
            onClick={() => raiseHand(!isHandRaised)}
            disabled={remoteParticipants.length === 0}
            className={`control-btn p-2.5 sm:p-3.5 rounded-full border disabled:opacity-30 disabled:pointer-events-none ${
              isHandRaised
                ? "bg-md-secondary-container text-md-on-secondary-container border-transparent"
                : "bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface border-transparent"
            }`}
            title={isHandRaised ? "Lower Hand" : "Raise Hand"}
            aria-pressed={isHandRaised}
          >
            <Hand className={`w-4 h-4 sm:w-5 sm:h-5 ${isHandRaised ? "animate-wave" : ""}`} />
          </button>
          {!hideMediaControls && (
            <>
              {/* Mute Mic */}
              <button
                onClick={toggleMicrophone}
                disabled={!canUseMicrophone}
                className={`control-btn p-2.5 sm:p-3.5 rounded-full border disabled:opacity-30 disabled:pointer-events-none ${
                  audioEnabled
                    ? "bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface border-transparent"
                    : "bg-md-error-container border-md-error/40 text-md-on-error-container hover:bg-md-error-container/80"
                }`}
                title={
                  canUseMicrophone ? (audioEnabled ? "Mute Mic" : "Unmute Mic") : noPublishReason
                }
              >
                {audioEnabled ? (
                  <Mic className="w-4 h-4 sm:w-5 sm:h-5 animate-pop-in" />
                ) : (
                  <MicOff className="w-4 h-4 sm:w-5 sm:h-5 animate-pop-in" />
                )}
              </button>
              {/* Mic Sound Bar Visualizer - hidden on mobile and when the mic isn't allowed */}
              {canUseMicrophone && (
                <div className="hidden md:block">
                  <MicVisualizer
                    isActive={audioEnabled}
                    mediaStreamTrack={
                      room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track
                        ?.mediaStreamTrack
                    }
                  />
                </div>
              )}
              {/* Toggle Camera */}
              <button
                onClick={toggleCamera}
                disabled={!canUseCamera}
                className={`control-btn p-2.5 sm:p-3.5 rounded-full border disabled:opacity-30 disabled:pointer-events-none ${
                  videoEnabled
                    ? "bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface border-transparent"
                    : "bg-md-error-container border-md-error/40 text-md-on-error-container hover:bg-md-error-container/80"
                }`}
                title={
                  canUseCamera ? (videoEnabled ? "Stop Camera" : "Start Camera") : noPublishReason
                }
              >
                {videoEnabled ? (
                  <VideoIcon className="w-4 h-4 sm:w-5 sm:h-5 animate-pop-in" />
                ) : (
                  <VideoOff className="w-4 h-4 sm:w-5 sm:h-5 animate-pop-in" />
                )}
              </button>
              {/* Screen Share */}
              <button
                onClick={toggleScreenShare}
                disabled={!canShareScreen}
                className={`control-btn p-2.5 sm:p-3.5 rounded-full border disabled:opacity-30 disabled:pointer-events-none ${
                  isScreenSharing
                    ? "bg-md-secondary-container text-md-on-secondary-container border-transparent"
                    : "bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface border-transparent"
                }`}
                title={
                  canShareScreen
                    ? isScreenSharing
                      ? "Stop Screen Share"
                      : "Share Screen"
                    : noPublishReason
                }
              >
                {isScreenSharing ? (
                  <MonitorOff className="w-4 h-4 sm:w-5 sm:h-5 animate-pop-in" />
                ) : (
                  <Monitor className="w-4 h-4 sm:w-5 sm:h-5 animate-pop-in" />
                )}
              </button>
            </>
          )}
          {/* Recording (hosts and co-hosts) */}
          {isAdmin && (
            <button
              onClick={toggleRecording}
              disabled={isRecordingLoading}
              className={`control-btn p-2.5 sm:p-3.5 rounded-full border disabled:opacity-50 ${
                isRecording
                  ? "bg-md-error-container border-md-error/40 text-md-error"
                  : "bg-transparent hover:bg-md-surface-container-highest text-md-on-surface-variant hover:text-md-on-surface border-transparent"
              }`}
              title={isRecording ? "Stop Recording" : "Start Recording"}
            >
              {isRecording ? (
                <Square className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current animate-pop-in" />
              ) : (
                <Circle className="w-4 h-4 sm:w-5 sm:h-5 animate-pop-in" />
              )}
            </button>
          )}
        </div>
      </footer>

      {/* Leave confirmation modal */}
      {showLeaveModal && (
        <LeaveConfirmModal
          onConfirm={handleLeaveConfirm}
          onCancel={() => setShowLeaveModal(false)}
        />
      )}
    </div>
  );
}
